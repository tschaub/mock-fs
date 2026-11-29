const fs = require('fs');
const {syncBuiltinESMExports} = require('module');
const {FSError} = require('./error.js');

function withDescriptor(binding, fd, operation) {
  try {
    return operation(fd);
  } finally {
    binding.close(fd);
  }
}

function completeJob(job, operation) {
  let result;
  try {
    result = operation();
  } catch (error) {
    setImmediate(() => job.ondone(error));
    return;
  }
  // A descriptor of -1 indicates that the read completed in the job.
  setImmediate(() => job.ondone(null, result, -1));
}

function patchPromiseJob(binding, name, operation) {
  const NativeJob = binding[name];
  binding[name] = function (...args) {
    const mocked = binding._mockedBinding;
    if (!mocked) {
      return new NativeJob(...args);
    }
    return {
      run() {
        completeJob(this, () => operation(mocked, ...args));
      },
    };
  };
}

function patchReadJob(binding) {
  const prototype = binding.ReadFileJob.prototype;
  const run = prototype.run;
  const open = fs.open;

  // Callback readFile captured the constructor when Node initialized fs.
  // Patching its prototype also covers readFile references captured before us.
  prototype.run = function (path) {
    const mocked = binding._mockedBinding;
    if (!mocked) {
      return run.call(this, path);
    }
    open(path, this.context.options.flag, 0o666, (error, fd) => {
      if (error) {
        this.ondone(error);
        return;
      }
      completeJob(this, () =>
        withDescriptor(mocked, fd, (fd) => mocked.readFileBuffer(fd)),
      );
    });
  };

  // Promise readFile looks up the constructor each time and supplies numeric flags.
  patchPromiseJob(binding, 'ReadFileJob', (mocked, path, flags) =>
    withDescriptor(mocked, mocked.open(path, flags, 0o666), (fd) =>
      mocked.readFileBuffer(fd),
    ),
  );
}

function patchWriteJob(binding) {
  const prototype = binding.WriteFileJob.prototype;
  const run = prototype.run;
  const writeFile = fs.writeFile;

  // The native callback job does not expose its data, flags or mode. A reference
  // captured before mock-fs loaded must fail rather than write to disk.
  prototype.run = function (path) {
    if (binding._mockedBinding) {
      setImmediate(() => this.ondone(new FSError('ENOTSUP', path)));
      return;
    }
    return run.call(this, path);
  };

  fs.writeFile = function (path, data, options, callback) {
    if (!binding._mockedBinding || typeof path === 'number') {
      return writeFile.apply(this, arguments);
    }
    const cb = callback || options;
    if (
      options === null ||
      options === undefined ||
      typeof options === 'function'
    ) {
      options = {};
    } else if (typeof options === 'string') {
      options = {encoding: options};
    }
    const flush = typeof options === 'object' && options.flush;
    if (
      typeof options === 'object' &&
      (flush === undefined || flush === null || flush === false)
    ) {
      // Flush selects Node's request-based path. Mocked fsync is a no-op.
      options = Object.create(options, {flush: {value: true}});
    }
    return writeFile(path, data, options, cb);
  };
  syncBuiltinESMExports();

  patchPromiseJob(
    binding,
    'WriteFileJob',
    (mocked, path, flags, mode, data) => {
      const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      withDescriptor(mocked, mocked.open(path, flags, mode), (fd) =>
        mocked.writeBuffer(fd, buffer, 0, buffer.length, -1),
      );
    },
  );
}

module.exports = function patchFileJobs(binding) {
  if (typeof binding.ReadFileJob === 'function') {
    patchReadJob(binding);
  }
  if (typeof binding.WriteFileJob === 'function') {
    patchWriteJob(binding);
  }
};
