const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const Measurement = require('../models/Measurement');
const router = require('../routes/measurements');

// Exercise real multipart parsing and Mongoose validation without a production database.
let saved;
const originalCreate = Measurement.create;
const originalFind = Measurement.find;
const originalFindById = Measurement.findById;
before(async () => {
  Measurement.create = async (values) => {
    const doc = new Measurement(values);
    await doc.validate();
    saved.push(doc);
    return doc;
  };
  Measurement.find = ({ traineeId }) => ({
    sort: async () => saved.filter((m) => String(m.traineeId) === traineeId),
  });
  Measurement.findById = async (id) => {
    const doc = saved.find((m) => String(m._id) === id);
    if (doc) doc.save = async () => { await doc.validate(); return doc; };
    return doc;
  };

});
beforeEach(() => { saved = []; });
after(async () => {
  Measurement.create = originalCreate;
  Measurement.find = originalFind;
  Measurement.findById = originalFindById;

});
const traineeId = '507f1f77bcf86cd799439011';
function callRoute(method, req) {
  const layer = router.stack.find((entry) => entry.route?.methods[method]);
  return new Promise((resolve, reject) => {
    let status = 200;
    const res = {
      status(code) { status = code; return this; },
      json(body) { resolve({ status, json: async () => JSON.parse(JSON.stringify(body)) }); },
    };
    // Auth is tested separately below; exercise the final route handler here.
    Promise.resolve(layer.route.stack.at(-1).handle(req, res)).catch(reject);
  });
}
async function post(extra = {}) {
  const boundary = 'measurements-test-boundary';
  const values = { traineeId, date: '26/11/2026', BodyWeight: '56.6', ...extra };
  const body = Buffer.from(Object.entries(values).map(([key, value]) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`
  ).join('') + `--${boundary}--\r\n`);
  const req = Readable.from([body]);
  req.method = 'POST';
  req.headers = { 'content-type': `multipart/form-data; boundary=${boundary}`, 'content-length': String(body.length) };
  return callRoute('post', req);
}

test('new values survive a multipart POST and history GET as numbers', async () => {
  const response = await post({ BodyFatPercentage: '28.5', RMR: '1420' });
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.equal(created.BodyFatPercentage, 28.5);
  assert.equal(created.RMR, 1420);
  assert.equal(created.BodyWeight, 56.6);
  assert.equal(created.date, '2026-11-26');
  const history = await (await callRoute('get', { params: { traineeId } })).json();
  assert.equal(history[0].BodyFatPercentage, 28.5);
  assert.equal(history[0].RMR, 1420);
});
test('old clients may omit both new fields', async () => {
  const response = await post();
  assert.equal(response.status, 201);
  const doc = await response.json();
  assert.equal('BodyFatPercentage' in doc, false);
  assert.equal('RMR' in doc, false);
});
test('empty optional fields do not become zero', async () => {
  const response = await post({ BodyFatPercentage: '', RMR: '  ' });
  assert.equal(response.status, 201);
  const doc = await response.json();
  assert.equal('BodyFatPercentage' in doc, false);
  assert.equal('RMR' in doc, false);
});
test('zero and the upper body-fat boundary are preserved', async () => {
  for (const value of ['0', '100']) {
    const response = await post({ BodyFatPercentage: value });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).BodyFatPercentage, Number(value));
  }
});
for (const values of [
  { BodyFatPercentage: '-1' }, { BodyFatPercentage: '100.1' },
  { RMR: '0' }, { RMR: '-20' }, { RMR: '1420.5' },
]) test(`invalid input is rejected: ${JSON.stringify(values)}`, async () => {
  const response = await post(values);
  assert.equal(response.status, 400);
  assert.equal(saved.length, 0);
});


test('free text and below-navel measurements survive create and history', async () => {
  const response = await post({ BelowNavelCircumference: '94,5', BodyWeight: 'לא נשקלה', BodyFatPercentage: 'לא נמדד', RMR: 'בבדיקה', ArmCircumference: '30 ס״מ' });
  assert.equal(response.status, 201);
  const history = await (await callRoute('get', { params: { traineeId } })).json();
  assert.equal(history[0].BelowNavelCircumference, 94.5);
  assert.equal(history[0].BodyWeight, 'לא נשקלה');
  assert.equal(history[0].BodyFatPercentage, 'לא נמדד');
  assert.equal(history[0].RMR, 'בבדיקה');
  assert.equal(history[0].ArmCircumference, '30 ס״מ');
});
const edit = (id, body, role = 'coach') => callRoute('patch', { params: { id }, body, user: { role } });
test('editing updates the existing record, preserves photos and ignores protected fields', async () => {
  const created = await (await post({ BodyFatPercentage: '28.5' })).json();
  saved[0].imagePaths = ['uploads/measurements/original.jpg'];
  saved[0].imagePath = 'uploads/measurements/original.jpg';
  const result = await edit(created._id, { BodyWeight: 'לא נשקלה', BelowNavelCircumference: '90', date: '2026-12-14', traineeId: '507f1f77bcf86cd799439012', imagePaths: [], imagePath: '' });
  assert.equal(result.status, 200);
  const doc = await result.json();
  assert.equal(saved.length, 1);
  assert.equal(doc._id, created._id);
  assert.equal(doc.traineeId, traineeId);
  assert.equal(doc.BodyWeight, 'לא נשקלה');
  assert.equal(doc.BelowNavelCircumference, 90);
  assert.equal(doc.BodyFatPercentage, 28.5);
  assert.equal(doc.date, '2026-12-14');
  assert.deepEqual(doc.imagePaths, ['uploads/measurements/original.jpg']);
  assert.equal(doc.imagePath, 'uploads/measurements/original.jpg');
});
test('blank edits clear only the supplied field and zero stays numeric', async () => {
  const doc = await (await post({ RMR: '1400', BodyFatPercentage: '25' })).json();
  const result = await edit(doc._id, { RMR: ' ', BodyFatPercentage: '0' });
  assert.equal(result.status, 200);
  const updated = await result.json();
  assert.equal('RMR' in updated, false);
  assert.equal(updated.BodyFatPercentage, 0);
  assert.equal(updated.BodyWeight, 56.6);
});
test('trainees cannot edit measurements and missing records return 404', async () => {
  const doc = await (await post()).json();
  assert.equal((await edit(doc._id, { BodyWeight: '70' }, 'trainee')).status, 403);
  assert.equal(saved[0].BodyWeight, 56.6);
  assert.equal((await edit('507f1f77bcf86cd799439099', {})).status, 404);
});
test('edits reject invalid dates, object values, long notes and invalid numeric RMR', async () => {
  for (const body of [{ date: '2026-02-30' }, { BodyWeight: { bad: 1 } }, { ArmCircumference: 'x'.repeat(201) }, { RMR: '12.5' }, { BodyFatPercentage: '101' }]) {
    const doc = await (await post()).json();
    assert.equal((await edit(doc._id, body)).status, 400);
  }
});
test('edit route requires authentication before accessing a record', async () => {
  const route = router.stack.find((entry) => entry.route?.methods.patch).route;
  let status;
  route.stack[0].handle({ headers: {} }, { status(code) { status = code; return this; }, json() {} }, () => assert.fail('authentication bypassed'));
  assert.equal(status, 401);
});
