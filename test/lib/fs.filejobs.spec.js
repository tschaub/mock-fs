const assert = require('assert').strict;
const {execFile} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {pathToFileURL} = require('url');
const {promisify} = require('util');
const {afterEach, beforeEach, describe, it} = require('mocha');

// Capture the original functions before any test loads mock-fs.
const packagePath = require.resolve('../../lib/index.js');
const readFile = promisify(fs.readFile);
const readFileAsync = fs.promises.readFile;
const writeFileAsync = fs.promises.writeFile;
const appendFileAsync = fs.promises.appendFile;

describe('filesystem job compatibility', function () {
  let mock;
  let directory;
  let realFile;
  let virtualFile;
  let supportsReadBuffer;

  beforeEach(function () {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-fs-filejobs-'));
    realFile = path.join(directory, 'real.txt');
    virtualFile = path.join(directory, 'virtual.txt');
    fs.writeFileSync(realFile, 'disk');
    const buffer = Buffer.alloc(4);
    supportsReadBuffer =
      fs.readFileSync(realFile, {buffer}).buffer === buffer.buffer;
  });

  afterEach(function () {
    mock?.restore();
    fs.rmSync(directory, {recursive: true, force: true});
  });

  it('imports in a fresh Node process and intercepts captured callbacks', async function () {
    await promisify(execFile)(process.execPath, [
      '-e',
      `
      const assert = require('assert').strict;
      const fs = require('fs');
      const {promisify} = require('util');
      const read = promisify(fs.readFile);
      const write = promisify(fs.writeFile);
      const mock = require(process.argv[1]);
      const file = process.argv[2];
      process.exitCode = 2;
      (async () => {
        mock({[file]: 'mocked'});
        try {
          assert.equal(await read(file, 'utf8'), 'mocked');
          if (typeof process.binding('fs').WriteFileJob === 'function') {
            await assert.rejects(write(file, 'unsafe'), {code: 'ENOTSUP'});
          }
        } finally {
          mock.restore();
        }
        assert.equal(await read(file, 'utf8'), 'disk');
        process.exitCode = 0;
      })().catch((error) => {
        console.error(error);
        process.exitCode = 1;
      });
      `,
      packagePath,
      realFile,
    ]);
  });

  it('reads virtual data and hides disk files across mock and restore cycles', async function () {
    mock = require(packagePath);
    assert.equal(await readFile(realFile, 'utf8'), 'disk');
    assert.equal(await readFileAsync(realFile, 'utf8'), 'disk');
    assert.equal(fs.readFileSync(realFile, 'utf8'), 'disk');

    const contents = Buffer.alloc(512 * 1024 + 1, 'x');
    mock({[virtualFile]: contents});
    assert.deepEqual(await readFile(virtualFile), contents);
    assert.deepEqual(await readFileAsync(virtualFile), contents);
    assert.deepEqual(fs.readFileSync(virtualFile), contents);
    for (const read of [readFile, readFileAsync]) {
      await assert.rejects(read(realFile), (error) => {
        assert.equal(error.code, 'ENOENT');
        assert.equal(
          path.toNamespacedPath(error.path),
          path.toNamespacedPath(realFile),
        );
        return true;
      });
    }
    assert.throws(() => fs.readFileSync(realFile), {code: 'ENOENT'});
    await assert.rejects(readFile(directory), {code: 'EISDIR'});
    assert.equal(await mock.bypass(() => readFile(realFile, 'utf8')), 'disk');

    mock.restore();
    await assert.rejects(readFile(virtualFile), {code: 'ENOENT'});
    mock({[realFile]: 'shadow'});
    assert.equal(await readFile(pathToFileURL(realFile), 'utf8'), 'shadow');
    assert.equal(
      await readFileAsync(Buffer.from(realFile), {encoding: 'utf8'}),
      'shadow',
    );
    assert.equal(fs.readFileSync(realFile, 'utf8'), 'shadow');

    mock.restore();
    mock.restore();
    assert.equal(await readFile(realFile, 'utf8'), 'disk');
    assert.equal(await readFileAsync(realFile, 'utf8'), 'disk');
    assert.equal(fs.readFileSync(realFile, 'utf8'), 'disk');
  });

  it('leaves caller-owned descriptors open and respects their position', async function () {
    mock = require(packagePath);
    mock({[virtualFile]: 'hello'});
    const fd = fs.openSync(virtualFile, 'r');
    try {
      fs.readSync(fd, Buffer.alloc(1), 0, 1, null);
      assert.equal(await readFile(fd, 'utf8'), 'ello');
      assert.equal(fs.readFileSync(fd).length, 0);
      assert.equal(fs.fstatSync(fd).size, 5);
    } finally {
      fs.closeSync(fd);
    }

    const handle = await fs.promises.open(virtualFile, 'r');
    try {
      assert.equal(await readFileAsync(handle, 'utf8'), 'hello');
      assert.equal((await handle.stat()).size, 5);
    } finally {
      await handle.close();
    }
  });

  it('delivers abort errors while a path read is in progress', async function () {
    mock = require(packagePath);
    mock({[virtualFile]: 'hello'});
    for (const read of [readFile, readFileAsync]) {
      const controller = new AbortController();
      const pending = read(virtualFile, {signal: controller.signal});
      controller.abort();
      await assert.rejects(pending, {name: 'AbortError', code: 'ABORT_ERR'});
    }
  });

  it('uses explicit buffers and factories on runtimes that support them', async function () {
    if (!supportsReadBuffer) {
      return;
    }
    mock = require(packagePath);
    const unknownSizeFile = path.join(directory, 'unknown-size.txt');
    mock({
      [virtualFile]: 'hello',
      [realFile]: '',
      [unknownSizeFile]: () => {
        const file = mock.file({content: 'hello'})();
        const getStats = file.getStats;
        file.getStats = function () {
          const stats = getStats.apply(this, arguments);
          stats[1] &= ~fs.constants.S_IFMT;
          return stats;
        };
        return file;
      },
    });
    for (const read of [readFile, readFileAsync, fs.readFileSync]) {
      const buffer = new Uint8Array(10);
      const result = await read(virtualFile, {buffer});
      assert.equal(result.buffer, buffer.buffer);
      assert.equal(result.toString(), 'hello');
      assert.equal((await read(realFile, {buffer: Buffer.alloc(0)})).length, 0);
      await assert.rejects(
        async () => read(virtualFile, {buffer: Buffer.alloc(1)}),
        {
          code: 'ERR_INVALID_ARG_VALUE',
        },
      );
    }
    assert.equal(
      (await readFile(unknownSizeFile, {buffer: Buffer.alloc(5)})).toString(),
      'hello',
    );
    await assert.rejects(readFile(unknownSizeFile, {buffer: Buffer.alloc(4)}), {
      code: 'ERR_INVALID_ARG_VALUE',
    });

    const fd = fs.openSync(virtualFile, 'r');
    try {
      const buffer = Buffer.alloc(5);
      assert.equal(
        await readFile(fd, {
          encoding: 'utf8',
          buffer: (size) => {
            assert.equal(size, 5);
            return buffer;
          },
        }),
        'hello',
      );
      assert.equal(buffer.toString(), 'hello');
    } finally {
      fs.closeSync(fd);
    }
  });

  it('writes and appends through the mock and restores disk writes', async function () {
    mock = require(packagePath);
    mock({[realFile]: 'virtual'});
    await promisify(fs.writeFile)(pathToFileURL(realFile), 'callback');
    await promisify(fs.appendFile)(realFile, ' append');
    assert.equal(fs.readFileSync(realFile, 'utf8'), 'callback append');
    await writeFileAsync(realFile, new Uint16Array([0x4141]));
    await appendFileAsync(realFile, ' append');
    assert.equal(fs.readFileSync(realFile, 'utf8'), 'AA append');
    assert.equal(
      mock.bypass(() => fs.readFileSync(realFile, 'utf8')),
      'disk',
    );

    mock.restore();
    await promisify(fs.writeFile)(realFile, 'restored');
    await appendFileAsync(realFile, ' append');
    assert.equal(fs.readFileSync(realFile, 'utf8'), 'restored append');
  });
});
