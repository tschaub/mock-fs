const assert = require('assert').strict;
const fs = require('fs');
const os = require('os');
const path = require('path');
const {pathToFileURL} = require('url');
const {promisify} = require('util');
const {afterEach, describe, it} = require('mocha');
const mock = require('../../lib/index.js');

describe('recursive filesystem removal', function () {
  afterEach(mock.restore);

  for (const [name, remove] of [
    ['fs.rm()', promisify(fs.rm)],
    ['fs.promises.rm()', fs.promises.rm],
    ['fs.rmSync()', fs.rmSync],
  ]) {
    for (const files of [{}, {'leaf.txt': 'content'}]) {
      const contents = Object.keys(files).length ? 'a non-empty' : 'an empty';
      it(`${name} recursively removes ${contents} directory tree`, async function () {
        mock({'parent/child/nested': files});
        assert.equal(fs.statSync('parent').nlink, 3);
        await remove('parent/child', {recursive: true});
        assert.equal(fs.existsSync('parent/child'), false);
        assert.equal(fs.statSync('parent').nlink, 2);
      });
    }
  }

  it('rmSync removes the virtual entry and leaves the disk entry intact', function () {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-fs-rm-'));
    const shared = path.join(directory, 'shared.txt');
    const bypassed = path.join(directory, 'bypassed.txt');
    const virtualOnly = path.join(directory, 'virtual-only.txt');
    try {
      fs.writeFileSync(shared, 'disk');
      fs.writeFileSync(bypassed, 'disk');
      mock({[shared]: 'mock', [bypassed]: 'mock', [virtualOnly]: 'mock'});
      fs.rmSync(pathToFileURL(shared));
      assert.equal(fs.existsSync(shared), false);
      fs.rmSync(Buffer.from(virtualOnly));
      assert.equal(fs.existsSync(virtualOnly), false);

      mock.bypass(() => fs.rmSync(bypassed));
      assert.equal(fs.readFileSync(bypassed, 'utf8'), 'mock');
      mock.restore();
      assert.equal(fs.existsSync(bypassed), false);
      assert.equal(fs.readFileSync(shared, 'utf8'), 'disk');
      fs.rmSync(shared);
      assert.equal(fs.existsSync(shared), false);
    } finally {
      mock.restore();
      fs.rmSync(directory, {recursive: true, force: true});
    }
  });

  it('rmSync honors force only for missing entries and requires recursion for directories', function () {
    mock({'directory/leaf.txt': 'content'});
    fs.rmSync('directory/missing', {force: true});
    fs.rmSync('missing/tree', {force: true, recursive: true});
    assert.throws(() => fs.rmSync('directory/missing'), {code: 'ENOENT'});
    assert.throws(() => fs.rmSync('directory', {force: true}), {
      code: 'ERR_FS_EISDIR',
    });
    assert.equal(fs.readFileSync('directory/leaf.txt', 'utf8'), 'content');
  });

  it('rmSync removes symlinks during recursion and preserves their targets', function () {
    mock({
      'target/leaf.txt': 'content',
      'tree/link': mock.symlink({path: '../target'}),
      'tree/dangling': mock.symlink({path: '../missing'}),
    });
    fs.rmSync('tree', {recursive: true});
    assert.equal(fs.existsSync('tree'), false);
    assert.equal(fs.readFileSync('target/leaf.txt', 'utf8'), 'content');
  });

  if (process.getuid && process.getuid() !== 0) {
    it('rmSync refuses to remove a directory from a non-writable parent', function () {
      mock({
        parent: mock.directory({
          mode: 0o555,
          items: {child: {}},
        }),
      });
      assert.throws(() => fs.rmSync('parent/child', {recursive: true}), {
        code: 'EACCES',
      });
      assert.equal(fs.existsSync('parent/child'), true);
    });
  }
});
