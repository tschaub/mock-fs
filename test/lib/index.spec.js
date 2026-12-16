const fs = require('fs');
const os = require('os');
const path = require('path');
const {afterEach, beforeEach, describe, it, xit} = require('mocha');
const Directory = require('../../lib/directory.js');
const File = require('../../lib/file.js');
const mock = require('../../lib/index.js');
const {fixWin32Permissions} = require('../../lib/item.js');
const helper = require('../helper.js');

const assert = helper.assert;
const assetsPath = path.resolve(__dirname, '../assets');

describe('The API', function () {
  describe('mock()', function () {
    it('configures the real fs module with a mock file system', function () {
      mock({
        'fake-file-for-testing-only': 'file content',
      });

      assert.isTrue(fs.existsSync('fake-file-for-testing-only'));

      mock.restore();
    });

    it('provides direct access to the internal filesystem object', function () {
      mock();
      const root = mock.getMockRoot();
      assert.notDeepEqual(root, {});
      mock.restore();
      assert.deepEqual(mock.getMockRoot(), {});
    });

    it('creates process.cwd() and os.tmpdir() by default', function () {
      mock();

      assert.isTrue(fs.statSync(process.cwd()).isDirectory());
      let tmp;
      if (os.tmpdir) {
        tmp = os.tmpdir();
      } else if (os.tmpDir) {
        tmp = os.tmpDir();
      }
      if (tmp) {
        assert.isTrue(fs.statSync(tmp).isDirectory());
      }

      mock.restore();
    });

    it('passes the createCwd option to the FileSystem constructor', function () {
      mock({}, {createCwd: false});

      assert.isFalse(fs.existsSync(process.cwd()));

      mock.restore();
    });

    it('passes the createTmp option to the FileSystem constructor', function () {
      mock({}, {createTmp: false});

      let tmp;
      if (os.tmpdir) {
        tmp = os.tmpdir();
      } else if (os.tmpDir) {
        tmp = os.tmpDir();
      }
      if (tmp) {
        assert.isFalse(fs.existsSync(tmp));
      }

      mock.restore();
    });

    xit('uses the real fs module in require() calls', function () {
      mock({foo: 'bar'});

      const pkg = require('../../package.json');
      assert.equal(pkg.name, 'mock-fs');

      mock.restore();
    });
  });

  describe('mock.restore()', function () {
    it('restores bindings for the real file system', function () {
      mock({
        'fake-file-for-testing-only': 'file content',
      });

      assert.isTrue(fs.existsSync('fake-file-for-testing-only'));

      mock.restore();
      assert.isFalse(fs.existsSync('fake-file-for-testing-only'));
    });
  });

  describe('mock.file()', function () {
    afterEach(mock.restore);

    it('lets you create files with additional properties', function (done) {
      mock({
        'path/to/file.txt': mock.file({
          content: 'file content',
          mtime: new Date(8675309),
          mode: parseInt('0644', 8),
        }),
      });

      fs.stat('path/to/file.txt', function (err, stats) {
        if (err) {
          return done(err);
        }
        assert.isTrue(stats.isFile());
        assert.isFalse(stats.isDirectory());
        assert.equal(stats.mtime.getTime(), 8675309);
        assert.equal(stats.mode & parseInt('0777', 8), parseInt('0644', 8));
        done();
      });
    });
  });

  describe('mock.directory()', function () {
    afterEach(mock.restore);

    it('lets you create directories with more properties', function (done) {
      mock({
        'path/to/dir': mock.directory({
          mtime: new Date(8675309),
          mode: parseInt('0644', 8),
        }),
      });

      fs.stat('path/to/dir', function (err, stats) {
        if (err) {
          return done(err);
        }
        assert.isFalse(stats.isFile());
        assert.isTrue(stats.isDirectory());
        assert.equal(stats.mtime.getTime(), 8675309);
        assert.equal(stats.mode & parseInt('0777', 8), parseInt('0644', 8));
        done();
      });
    });

    it('works with a trailing slash', function () {
      mock({
        'path/to/dir/': mock.directory({
          mtime: new Date(8675309),
          mode: parseInt('0644', 8),
        }),
      });

      assert.isTrue(fs.statSync('path/to/dir').isDirectory());
      assert.isTrue(fs.statSync('path/to/dir/').isDirectory());
    });

    it('works without a trailing slash', function () {
      mock({
        'path/to/dir': mock.directory({
          mtime: new Date(8675309),
          mode: parseInt('0644', 8),
        }),
      });

      assert.isTrue(fs.statSync('path/to/dir').isDirectory());
      assert.isTrue(fs.statSync('path/to/dir/').isDirectory());
    });
  });

  describe('mock.symlink()', function () {
    afterEach(mock.restore);

    it('lets you create symbolic links', function () {
      mock({
        'path/to/file': 'content',
        'path/to/link': mock.symlink({path: './file'}),
      });

      const stats = fs.statSync('path/to/link');
      assert.isTrue(stats.isFile());
      assert.equal(String(fs.readFileSync('path/to/link')), 'content');
    });
  });

  describe(`mock.load()`, () => {
    const statsCompareKeys = [
      'birthtime',
      'ctime',
      'mtime',
      'gid',
      'uid',
      'mode',
    ];
    const filterStats = (stats) => {
      const res = {};
      for (const key of statsCompareKeys) {
        const k =
          (stats.hasOwnProperty(key) && key) ||
          (stats.hasOwnProperty(`_${key}`) && `_${key}`) ||
          (stats.hasOwnProperty(`${key}Ms`) && `${key}Ms`);

        if (k) {
          res[key] =
            k === 'mode' && stats.isDirectory()
              ? fixWin32Permissions(stats[k])
              : k.endsWith('Ms')
                ? new Date(stats[k])
                : stats[k];
        }
      }
      return res;
    };

    describe(`File`, () => {
      const filePath = path.join(assetsPath, 'file1.txt');

      it('creates a File factory with correct attributes', () => {
        const file = mock.load(filePath)();
        const stats = fs.statSync(filePath);

        assert.instanceOf(file, File);
        assert.deepEqual(filterStats(file), filterStats(stats));
      });
      describe('lazy=true', () => {
        let file;
        beforeEach(() => (file = mock.load(filePath)()));

        it('creates accessors', () => {
          assert.typeOf(
            Object.getOwnPropertyDescriptor(file, '_content').get,
            'function',
          );
          assert.typeOf(
            Object.getOwnPropertyDescriptor(file, '_content').set,
            'function',
          );
        });
        it('read file loads data and replaces accessors', () => {
          assert.equal(file._content.toString(), 'data1');

          assert.instanceOf(
            Object.getOwnPropertyDescriptor(file, '_content').value,
            Buffer,
          );
          assert.isNotOk(
            Object.getOwnPropertyDescriptor(file, '_content').get,
            'function',
          );
          assert.isNotOk(
            Object.getOwnPropertyDescriptor(file, '_content').set,
            'function',
          );
        });
        it('write file updates content and replaces accessors', () => {
          file._content = Buffer.from('new data');

          assert.equal(file._content.toString(), 'new data');
          assert.instanceOf(
            Object.getOwnPropertyDescriptor(file, '_content').value,
            Buffer,
          );
          assert.isNotOk(
            Object.getOwnPropertyDescriptor(file, '_content').get,
            'function',
          );
          assert.isNotOk(
            Object.getOwnPropertyDescriptor(file, '_content').set,
            'function',
          );
        });
      });

      it('lazy=false loads file content', () => {
        const file = mock.load(path.join(assetsPath, 'file1.txt'), {
          lazy: false,
        })();

        assert.equal(
          Object.getOwnPropertyDescriptor(file, '_content').value.toString(),
          'data1',
        );
      });

      it('can read file from mocked FS', () => {
        mock({'/file': mock.load(filePath)});
        assert.equal(fs.readFileSync('/file'), 'data1');
        mock.restore();
      });
    });

    describe(`Dir`, () => {
      it('creates a Directory factory with correct attributes', () => {
        const dir = mock.load(assetsPath)();
        const stats = fs.statSync(assetsPath);

        assert.instanceOf(dir, Directory);
        assert.deepEqual(filterStats(dir), filterStats(stats));
      });
      describe('recursive=true', () => {
        it('creates all files & dirs', () => {
          const base = mock.load(assetsPath, {recursive: true})();
          const baseDir = base._items.dir;
          const baseDirSubdir = baseDir._items.subdir;

          assert.instanceOf(base, Directory);
          assert.instanceOf(base._items['file1.txt'], File);
          assert.instanceOf(baseDir, Directory);
          assert.instanceOf(baseDir._items['file2.txt'], File);
          assert.instanceOf(baseDirSubdir, Directory);
          assert.instanceOf(baseDirSubdir._items['file3.txt'], File);
        });
        it('respects lazy setting', () => {
          let dir;
          const getFile = () =>
            dir._items.dir._items.subdir._items['file3.txt'];

          dir = mock.load(assetsPath, {recursive: true, lazy: true})();
          assert.typeOf(
            Object.getOwnPropertyDescriptor(getFile(), '_content').get,
            'function',
          );

          dir = mock.load(assetsPath, {recursive: true, lazy: false})();
          assert.instanceOf(
            Object.getOwnPropertyDescriptor(getFile(), '_content').value,
            Buffer,
          );
        });
      });

      it('recursive=false creates files & does not recurse', () => {
        const base = mock.load(assetsPath, {recursive: false})();
        assert.instanceOf(base, Directory);
        assert.instanceOf(base._items['file1.txt'], File);
        assert.isNotOk(base._items.dir);
      });

      it('can read file from mocked FS', () => {
        mock({'/dir': mock.load(assetsPath, {recursive: true})});
        assert.equal(fs.readFileSync('/dir/file1.txt'), 'data1');
        mock.restore();
      });
    });
  });
});

describe('process.cwd()', function () {
  afterEach(mock.restore);

  it('maintains current working directory', function () {
    const originalCwd = process.cwd();
    mock();

    const cwd = process.cwd();
    assert.equal(cwd, originalCwd);
  });

  it('allows changing directory', function () {
    const originalCwd = process.cwd();
    mock({
      dir: {},
    });

    process.chdir('dir');
    const cwd = process.cwd();
    assert.equal(cwd, path.join(originalCwd, 'dir'));
  });

  it('prevents changing directory to non-existent path', function () {
    mock();

    let err;
    try {
      process.chdir('dir');
    } catch (e) {
      err = e;
    }
    assert.instanceOf(err, Error);
    assert.equal(err.code, 'ENOENT');
  });

  it('prevents changing directory to non-directory path', function () {
    mock({
      file: '',
    });

    let err;
    try {
      process.chdir('file');
    } catch (e) {
      err = e;
    }
    assert.instanceOf(err, Error);
    assert.equal(err.code, 'ENOTDIR');
  });

  it('restores original methods on restore', function () {
    const originalCwd = process.cwd;
    const originalChdir = process.chdir;
    mock();

    mock.restore();
    assert.equal(process.cwd, originalCwd);
    assert.equal(process.chdir, originalChdir);
  });

  it('restores original working directory on restore', function () {
    const originalCwd = process.cwd();
    mock({
      dir: {},
    });

    process.chdir('dir');
    mock.restore();

    const cwd = process.cwd();
    assert.equal(cwd, originalCwd);
  });
});

if (process.getuid && process.getgid) {
  describe('security', function () {
    afterEach(mock.restore);

    it('denies dir listing without execute on parent', function () {
      mock({
        secure: mock.directory({
          mode: parseInt('0666', 8),
          items: {
            insecure: {
              file: 'file content',
            },
          },
        }),
      });

      let err;
      try {
        fs.readdirSync('secure/insecure');
      } catch (e) {
        err = e;
      }
      assert.instanceOf(err, Error);
      assert.equal(err.code, 'EACCES');
    });

    it('denies file read without execute on parent', function () {
      mock({
        secure: mock.directory({
          mode: parseInt('0666', 8),
          items: {
            insecure: {
              file: 'file content',
            },
          },
        }),
      });

      let err;
      try {
        fs.readFileSync('secure/insecure/file');
      } catch (e) {
        err = e;
      }
      assert.instanceOf(err, Error);
      assert.equal(err.code, 'EACCES');
    });

    it('denies file read without read on file', function () {
      mock({
        insecure: {
          'write-only': mock.file({
            mode: parseInt('0222', 8),
            content: 'write only',
          }),
        },
      });

      let err;
      try {
        fs.readFileSync('insecure/write-only');
      } catch (e) {
        err = e;
      }
      assert.instanceOf(err, Error);
      assert.equal(err.code, 'EACCES');
    });

    it('denies file write without write on file', function () {
      mock({
        insecure: {
          'read-only': mock.file({
            mode: parseInt('0444', 8),
            content: 'read only',
          }),
        },
      });

      let err;
      try {
        fs.writeFileSync('insecure/read-only', 'denied');
      } catch (e) {
        err = e;
      }
      assert.instanceOf(err, Error);
      assert.equal(err.code, 'EACCES');
    });
  });
}

describe('internal module stat isolation', function () {
  it('restores native stat classification outside a mock', function () {
    const real = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'mock-fs-stat-')),
    );
    const binding = process.binding('fs');
    try {
      assert.equal(binding.internalModuleStat(real), 1);
      mock({[real]: 'mock file'});
      assert.equal(binding.internalModuleStat(real), 0);
      mock.restore();
      assert.equal(binding.internalModuleStat(real), 1);
    } finally {
      mock.restore();
      fs.rmSync(real, {recursive: true, force: true});
    }
  });

  it('loads mock module contents and restores real module loading', function () {
    const real = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'mock-fs-module-')),
    );
    const filename = path.join(real, 'module.cjs');
    fs.writeFileSync(filename, 'module.exports = 42;');
    const moduleId = require.resolve(filename);
    try {
      mock({[filename]: 'module.exports = 13;'});
      assert.equal(require(moduleId), 13);
      delete require.cache[moduleId];
      mock.restore();
      assert.equal(require(moduleId), 42);
    } finally {
      mock.restore();
      delete require.cache[moduleId];
      fs.rmSync(real, {recursive: true, force: true});
    }
  });
});

describe('relative module stat cwd', function () {
  afterEach(mock.restore);

  it('resolves a logical cwd symlink before relative parent components', function () {
    const base = path.resolve('mock-stat-cwd');
    mock({
      [base]: {
        real: {nested: {'file.txt': 'content'}, 'outside.txt': 'outside'},
        logical: mock.symlink({path: 'real/nested'}),
      },
    });
    process.chdir(path.join(base, 'logical'));
    const binding = process.binding('fs');
    assert.equal(binding.internalModuleStat('file.txt'), 0);
    assert.equal(binding.internalModuleStat('../outside.txt'), 0);
    assert.equal(binding.internalModuleStat('..'), 1);
  });
});
