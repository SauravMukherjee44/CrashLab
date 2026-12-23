// Executed only inside the disposable Node container.
const fs = require('node:fs');
const path = require('node:path');
const { run } = require('node:test');
const { inspect } = require('node:util');
const { files, filename } = JSON.parse(fs.readFileSync(0, 'utf8'));
for (const [name, data] of files) {
  fs.mkdirSync(path.dirname(name), { recursive: true });
  fs.writeFileSync(name, data, { flag: 'wx' });
}
process.execArgv.length = 0;
const stream = run({ files: [path.resolve(filename)], concurrency: 1, isolation: 'none' });
for (const name of ['stdout', 'stderr'])
  stream.on('test:' + name, (data) => process.stdout.write(data.message));
function record(event, status) {
  const error = event.details.error;
  const cause = error?.cause || error;
  if (event.skip || event.todo) status = 'skipped';
  if (status === 'error' && cause?.code === 'ERR_ASSERTION') status = 'failed';
  const detail = cause
    ? inspect(cause, { depth: 2, maxStringLength: 1200, colors: false }).slice(0, 5000)
    : '';
  console.log('\nCRASHLAB_RESULT ' + JSON.stringify({ name: event.name, status, detail }));
  if (status !== 'passed') process.exitCode = 1;
}
stream.on('test:pass', (data) => record(data, 'passed'));
stream.on('test:fail', (data) => record(data, 'error'));
