const {rejects} = require('assert').strict;
const fs = require('fs');
const {promisify} = require('util');
const {afterEach, beforeEach, describe, it} = require('mocha');
const {satisfies} = require('semver');
const mock = require('../../lib/index.js');
const helper = require('../helper.js');

const assert = helper.assert;

const testParentPerms = process.getuid && process.getgid;

function setup() {
  mock({
    'path/to/empty': {},
    'path2/to': {
      empty: {
        deep: {},
      },
      'non-empty': {
        deep: {
          'b.file': 'lorem',
        },
        'a.file': '',
      },
    },
    'file.txt': 'content',
    unwriteable: mock.directory({
      mode: parseInt('0555', 8),
      items: {child: {}},
    }),
  });
}

describe('fs.rmdir(path, callback)', function () {
  beforeEach(setup);
  afterEach(mock.restore);

  it('removes an empty directory', function (done) {
    assert.equal(fs.statSync('path/to').nlink, 3);

    fs.rmdir('path/to/empty', function (err) {
      if (err) {
        return done(err);
      }
      assert.isFalse(fs.existsSync('path/to/empty'));
      assert.equal(fs.statSync('path/to').nlink, 2);
      done();
    });
  });

  it('supports Buffer input', function (done) {
    assert.equal(fs.statSync('path/to').nlink, 3);

    fs.rmdir(Buffer.from('path/to/empty'), function (err) {
      if (err) {
        return done(err);
      }
      assert.isFalse(fs.existsSync('path/to/empty'));
      assert.equal(fs.statSync('path/to').nlink, 2);
      done();
    });
  });

  it('promise removes an empty directory', function (done) {
    assert.equal(fs.statSync('path/to').nlink, 3);

    fs.promises
      .rmdir('path/to/empty')
      .then(function () {
        assert.isFalse(fs.existsSync('path/to/empty'));
        assert.equal(fs.statSync('path/to').nlink, 2);
        done();
      })
      .catch(done);
  });

  it('fails if not empty', function (done) {
    fs.rmdir('path/to', function (err) {
      assert.instanceOf(err, Error);
      assert.equal(err.code, 'ENOTEMPTY');
      done();
    });
  });

  it('promise fails if not empty', function (done) {
    fs.promises.rmdir('path/to').then(
      function () {
        done(new Error('should not succeed.'));
      },
      function (err) {
        assert.instanceOf(err, Error);
        assert.equal(err.code, 'ENOTEMPTY');
        done();
      },
    );
  });

  it('fails if file', function (done) {
    fs.rmdir('file.txt', function (err) {
      assert.instanceOf(err, Error);
      assert.equal(err.code, 'ENOTDIR');
      done();
    });
  });

  it('promise fails if file', function (done) {
    fs.promises.rmdir('file.txt').then(
      function () {
        done(new Error('should not succeed.'));
      },
      function (err) {
        assert.instanceOf(err, Error);
        assert.equal(err.code, 'ENOTDIR');
        done();
      },
    );
  });

  if (testParentPerms) {
    it('fails if parent is not writeable', function (done) {
      fs.rmdir('unwriteable/child', function (err) {
        assert.instanceOf(err, Error);
        assert.equal(err.code, 'EACCES');
        done();
      });
    });

    it('promise fails if parent is not writeable', function (done) {
      fs.promises.rmdir('unwriteable/child').then(
        function () {
          done(new Error('should not succeed.'));
        },
        function (err) {
          assert.instanceOf(err, Error);
          assert.equal(err.code, 'EACCES');
          done();
        },
      );
    });
  }
});

describe('fs.rmdirSync(path)', function () {
  beforeEach(setup);
  afterEach(mock.restore);

  it('removes an empty directory', function () {
    fs.rmdirSync('path/to/empty');
    assert.isFalse(fs.existsSync('path/empty'));
  });

  it('fails if directory does not exist', function () {
    assert.throws(function () {
      fs.rmdirSync('path/bogus');
    });
  });

  it('fails if not empty', function () {
    assert.throws(function () {
      fs.rmdirSync('path');
    });
  });

  it('fails if file', function () {
    assert.throws(function () {
      fs.rmdirSync('file.txt');
    });
  });

  if (testParentPerms) {
    it('fails if parent is not writeable', function () {
      assert.throws(function () {
        fs.rmdirSync('unwriteable/child');
      });
    });
  }
});

describe('legacy recursive rmdir', function () {
  beforeEach(setup);
  afterEach(mock.restore);

  for (const [name, remove] of [
    ['fs.rmdir()', promisify(fs.rmdir)],
    ['fs.promises.rmdir()', fs.promises.rmdir],
    ['fs.rmdirSync()', fs.rmdirSync],
  ]) {
    for (const directory of ['empty', 'non-empty']) {
      it(`${name} follows Node behavior for a recursive ${directory} directory`, async function () {
        const target = `path2/to/${directory}`;
        assert.equal(fs.statSync('path2/to').nlink, 4);
        if (satisfies(process.version, '>=25')) {
          await rejects(async () => remove(target, {recursive: true}), {
            code: 'ERR_INVALID_ARG_VALUE',
          });
          assert.isTrue(fs.existsSync(target));
          assert.equal(fs.statSync('path2/to').nlink, 4);
        } else {
          await remove(target, {recursive: true});
          assert.isFalse(fs.existsSync(target));
          assert.equal(fs.statSync('path2/to').nlink, 3);
        }
      });
    }
  }
});
