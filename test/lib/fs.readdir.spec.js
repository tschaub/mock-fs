const fs = require('fs');
const path = require('path');
const {afterEach, beforeEach, describe, it} = require('mocha');
const mock = require('../../lib/index.js');
const helper = require('../helper.js');

const assert = helper.assert;

describe('fs.readdir(path, callback)', function () {
  beforeEach(function () {
    mock({
      'path/to/file.txt': 'file content',
      nested: {
        sub: {
          dir: {
            'one.txt': 'one content',
            'two.txt': 'two content',
            empty: {},
          },
        },
      },
      denied: mock.directory({
        mode: 0o000,
        items: [
          {
            'one.txt': 'content',
          },
        ],
      }),
    });
  });
  afterEach(mock.restore);

  it('lists directory contents', function (done) {
    fs.readdir(path.join('path', 'to'), function (err, items) {
      assert.isNull(err);
      assert.isArray(items);
      assert.deepEqual(items, ['file.txt']);
      done();
    });
  });

  it('supports Buffer input', function (done) {
    fs.readdir(Buffer.from(path.join('path', 'to')), function (err, items) {
      assert.isNull(err);
      assert.isArray(items);
      assert.deepEqual(items, ['file.txt']);
      done();
    });
  });

  it('promise lists directory contents', function (done) {
    fs.promises
      .readdir(path.join('path', 'to'))
      .then(function (items) {
        assert.isArray(items);
        assert.deepEqual(items, ['file.txt']);
        done();
      })
      .catch(done);
  });

  it('lists nested directory contents', function (done) {
    fs.readdir(path.join('nested', 'sub', 'dir'), function (err, items) {
      assert.isNull(err);
      assert.isArray(items);
      assert.deepEqual(items, ['empty', 'one.txt', 'two.txt']);
      done();
    });
  });

  it('promise lists nested directory contents', function (done) {
    fs.promises
      .readdir(path.join('nested', 'sub', 'dir'))
      .then(function (items) {
        assert.isArray(items);
        assert.deepEqual(items, ['empty', 'one.txt', 'two.txt']);
        done();
      })
      .catch(done);
  });

  it('calls with an error for bogus path', function (done) {
    fs.readdir('bogus', function (err, items) {
      assert.instanceOf(err, Error);
      assert.isUndefined(items);
      done();
    });
  });

  it('promise calls with an error for bogus path', function (done) {
    fs.promises.readdir('bogus').then(
      function () {
        done(new Error('should not succeed.'));
      },
      function (err) {
        assert.instanceOf(err, Error);
        done();
      },
    );
  });

  it('calls with an error for restricted path', function (done) {
    fs.readdir('denied', function (err, items) {
      assert.instanceOf(err, Error);
      assert.equal(err.code, 'EACCES');
      assert.isUndefined(items);
      done();
    });
  });

  it('promise calls with an error for restricted path', function (done) {
    fs.promises.readdir('denied').then(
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

  it('should support "withFileTypes" option', function (done) {
    fs.readdir(
      path.join('nested', 'sub', 'dir'),
      {withFileTypes: true},
      function (err, items) {
        assert.isNull(err);
        assert.isArray(items);
        assert.deepEqual(
          items.map((i) => i.name),
          ['empty', 'one.txt', 'two.txt'],
        );
        assert.ok(items[0].isDirectory());
        assert.ok(items[1].isFile());
        assert.ok(items[2].isFile());
        done();
      },
    );
  });

  it('should support "withFileTypes" option', function (done) {
    fs.promises
      .readdir(path.join('nested', 'sub', 'dir'), {withFileTypes: true})
      .then(function (items) {
        assert.isArray(items);
        assert.deepEqual(
          items.map((i) => i.name),
          ['empty', 'one.txt', 'two.txt'],
        );
        assert.ok(items[0].isDirectory());
        assert.ok(items[1].isFile());
        assert.ok(items[2].isFile());
        done();
      })
      .catch(done);
  });

  it('should support "withFileTypes" option with "encoding" option', function (done) {
    fs.readdir(
      path.join('nested', 'sub', 'dir'),
      {withFileTypes: true, encoding: 'buffer'},
      function (err, items) {
        assert.isNull(err);
        assert.isArray(items);
        items.forEach(function (item) {
          assert.equal(Buffer.isBuffer(item.name), true);
        });
        const names = items.map(function (item) {
          return item.name.toString();
        });
        assert.deepEqual(names, ['empty', 'one.txt', 'two.txt']);
        assert.ok(items[0].isDirectory());
        assert.ok(items[1].isFile());
        assert.ok(items[2].isFile());
        done();
      },
    );
  });

  it('should support "withFileTypes" option with "encoding" option', function (done) {
    fs.promises
      .readdir(path.join('nested', 'sub', 'dir'), {
        withFileTypes: true,
        encoding: 'buffer',
      })
      .then(function (items) {
        assert.isArray(items);
        items.forEach(function (item) {
          assert.equal(Buffer.isBuffer(item.name), true);
        });
        const names = items.map(function (item) {
          return item.name.toString();
        });
        assert.deepEqual(names, ['empty', 'one.txt', 'two.txt']);
        assert.ok(items[0].isDirectory());
        assert.ok(items[1].isFile());
        assert.ok(items[2].isFile());
        done();
      });
  });
});

describe('fs.readdirSync(path)', function () {
  beforeEach(function () {
    mock({
      'path/to/file.txt': 'file content',
      nested: {
        sub: {
          dir: {
            'one.txt': 'one content',
            'two.txt': 'two content',
            empty: {},
          },
        },
      },
    });
  });
  afterEach(mock.restore);

  it('lists directory contents', function () {
    const items = fs.readdirSync(path.join('path', 'to'));
    assert.isArray(items);
    assert.deepEqual(items, ['file.txt']);
  });

  it('lists nested directory contents', function () {
    const items = fs.readdirSync(path.join('nested', 'sub', 'dir'));
    assert.isArray(items);
    assert.deepEqual(items, ['empty', 'one.txt', 'two.txt']);
  });

  it('throws for bogus path', function () {
    assert.throws(function () {
      fs.readdirSync('bogus');
    });
  });

  it('throws when access refused', function () {
    assert.throws(function () {
      fs.readdirSync('denied');
    });
  });
});

helper
  .inVersion('^18.17.0 || >=20.1.0')
  .describe('recursive directory isolation', function () {
    afterEach(mock.restore);
    const root = path.resolve('mock-only-recursive-root');
    const entries = {
      'file.txt': 'content',
      dir: {'nested.txt': 'nested', sub: {'deep.txt': 'deep'}},
    };
    const expected = [
      'dir',
      'file.txt',
      path.join('dir', 'nested.txt'),
      path.join('dir', 'sub'),
      path.join('dir', 'sub', 'deep.txt'),
    ].sort();

    function names(items, withFileTypes, base) {
      return items
        .map((item) =>
          withFileTypes
            ? path.relative(
                base,
                path.join(item.parentPath || item.path, item.name),
              )
            : item,
        )
        .sort();
    }

    [false, true].forEach(function (withFileTypes) {
      it(
        'lists mock-only descendants synchronously, withFileTypes=' +
          withFileTypes,
        function () {
          mock({[root]: entries});
          assert.deepEqual(
            names(
              fs.readdirSync(root, {recursive: true, withFileTypes}),
              withFileTypes,
              root,
            ),
            expected,
          );
        },
      );

      it(
        'lists mock-only descendants with callbacks, withFileTypes=' +
          withFileTypes,
        function (done) {
          mock({[root]: entries});
          fs.readdir(
            root,
            {recursive: true, withFileTypes},
            function (error, items) {
              if (error) {
                return done(error);
              }
              try {
                assert.deepEqual(names(items, withFileTypes, root), expected);
                done();
              } catch (error) {
                done(error);
              }
            },
          );
        },
      );

      it(
        'lists mock-only descendants with promises, withFileTypes=' +
          withFileTypes,
        async function () {
          mock({[root]: entries});
          const items = await fs.promises.readdir(root, {
            recursive: true,
            withFileTypes,
          });
          assert.deepEqual(names(items, withFileTypes, root), expected);
        },
      );

      it(
        'ignores conflicting real directories and restores native traversal, withFileTypes=' +
          withFileTypes,
        function () {
          const os = require('os');
          const real = fs.mkdtempSync(
            path.join(os.tmpdir(), 'mock-fs-readdir-'),
          );
          fs.mkdirSync(path.join(real, 'file.txt'));
          const native = fs.readdirSync(real, {recursive: true});
          try {
            mock({[real]: entries});
            assert.deepEqual(
              names(
                fs.readdirSync(real, {recursive: true, withFileTypes}),
                withFileTypes,
                real,
              ),
              expected,
            );
          } finally {
            mock.restore();
            assert.deepEqual(fs.readdirSync(real, {recursive: true}), native);
            fs.rmSync(real, {recursive: true, force: true});
          }
        },
      );
    });
  });
