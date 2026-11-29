const {AbortError} = require('./error.js');
const {FSReqCallback} = process.binding('fs');

/**
 * This is a workaround for getting access to the ReadFileContext
 * prototype, which we need to be able to patch its methods.
 * @return {Object} The prototype.
 */
exports.getReadFileContextPrototype = function () {
  const fs = require('fs');
  const fsBinding = process.binding('fs');

  const originalOpen = fsBinding.open;

  let proto;
  fsBinding.open = (_path, _flags, _mode, req) => {
    proto = Object.getPrototypeOf(req.context);
  };

  try {
    // An explicit buffer selects the request-based path on Node with ReadFileJob.
    fs.readFile('/ignored.txt', {buffer: Buffer.alloc(0)}, () => {});
  } finally {
    fsBinding.open = originalOpen;
  }

  return proto;
};

/**
 * This patches the ReadFileContext prototype to use mocked bindings
 * when available. This entire implementation is more or less fully
 * copied over from Node.js's /lib/internal/fs/read_file_context.js
 *
 * This patch is required to support Node.js v16+, where the ReadFileContext
 * closes directly over the internal fs bindings, and is also eagerly loader.
 *
 * See https://github.com/tschaub/mock-fs/issues/332 for more information.
 * @param {Object} prototype The ReadFileContext prototype object to patch.
 * @param {Function} getBinding Get the active mocked binding.
 */
exports.patchReadFileContext = function (
  prototype,
  getBinding = () => prototype._mockedBinding,
) {
  const origRead = prototype.read;
  const origClose = prototype.close;

  const kReadFileUnknownBufferLength = 64 * 1024;
  const kReadFileBufferLength = 512 * 1024;

  function readFileAfterRead(err, bytesRead) {
    const context = this.context;

    if (err) {
      return context.close(err);
    }
    if (this.checkOverflow) {
      if (bytesRead === 0) {
        return context.close();
      }
      const error = new TypeError(
        `The property '${context.bufferByteLengthName}' is too small to contain the entire file. Received ${context.buffer.byteLength}`,
      );
      error.code = 'ERR_INVALID_ARG_VALUE';
      return context.close(error);
    }
    context.pos += bytesRead;

    if (context.pos === context.size || bytesRead === 0) {
      context.close();
    } else {
      if (context.size === 0 && !context.userBuffer) {
        // Unknown size, just read until we don't get bytes.
        const buffer =
          bytesRead === kReadFileUnknownBufferLength
            ? context.buffer
            : context.buffer.slice(0, bytesRead);
        context.buffers.push(buffer);
      }
      context.read();
    }
  }

  function readFileAfterClose(err) {
    const context = this.context;
    const callback = context.callback;
    let buffer = null;

    if (context.err || err) {
      // This is a simplification from Node.js, where we don't bother merging the errors
      return callback(context.err || err);
    }

    try {
      if (context.userBuffer) {
        buffer = context.buffer.subarray(0, context.pos);
      } else if (context.size === 0) {
        buffer = Buffer.concat(context.buffers, context.pos);
      } else if (context.pos < context.size) {
        buffer = context.buffer.slice(0, context.pos);
      } else {
        buffer = context.buffer;
      }

      if (context.encoding) {
        buffer = buffer.toString(context.encoding);
      }
    } catch (err) {
      return callback(err);
    }

    callback(null, buffer);
  }

  prototype.read = function read() {
    const binding = getBinding();
    if (!binding) {
      return origRead.apply(this, arguments);
    }

    let buffer;
    let offset;
    let length;

    if (this.signal && this.signal.aborted) {
      const error = new AbortError();
      error.cause = this.signal.reason;
      return this.close(error);
    }
    let checkOverflow = false;
    if (this.userBuffer && this.size === 0) {
      buffer = this.buffer;
      offset = this.pos;
      length = buffer.byteLength - offset;
      if (length === 0) {
        checkOverflow = true;
        buffer = Buffer.allocUnsafe(1);
        offset = 0;
        length = 1;
      }
    } else if (this.size === 0) {
      buffer = Buffer.allocUnsafeSlow(kReadFileUnknownBufferLength);
      offset = 0;
      length = kReadFileUnknownBufferLength;
      this.buffer = buffer;
    } else {
      buffer = this.buffer;
      offset = this.pos;
      length = Math.min(kReadFileBufferLength, this.size - this.pos);
    }

    const req = new FSReqCallback();
    req.oncomplete = readFileAfterRead;
    req.context = this;
    req.checkOverflow = checkOverflow;

    // This call and the one in close() is what we want to change, the
    // rest is pretty much the same as Node.js except we don't have access
    // to some of the internal optimizations.
    binding.read(this.fd, buffer, offset, length, -1, req);
  };

  prototype.close = function close(err) {
    const binding = getBinding();
    if (!binding) {
      return origClose.apply(this, arguments);
    }

    if (this.isUserFd) {
      this.err = err;
      process.nextTick(function tick(context) {
        readFileAfterClose.apply({context}, [null]);
      }, this);
      return;
    }

    const req = new FSReqCallback();
    req.oncomplete = readFileAfterClose;
    req.context = this;
    this.err = err;

    binding.close(this.fd, req);
  };
};
