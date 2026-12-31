import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedBody, prepareIdPair, prepareSingleUpload } from './identityUpload.client.mjs';

const image = size => new File([new Uint8Array(size)], 'sample.png', { type: 'image/png' });

test('an in-budget ID pair retains its exact files, order and filenames', async () => {
  const front = image(3_300_000);
  const back = image(1_000_000);
  const [a, b] = await prepareIdPair(front, back);
  assert.equal(a, front);
  assert.equal(b, back);
  const form = new FormData();
  form.set('primaryId', a);
  form.set('reverseId', b);
  form.set('lastName', 'TEST �');
  const outbound = await checkedBody(form);
  assert.equal(outbound, form);
  assert.ok((await new Response(outbound).blob()).size < 4_500_000);
});

test('missing sides stay absent for server-side retrieval from the correction record', async () => {
  const file = image(100);
  assert.deepEqual(await prepareIdPair(file, undefined), [file, undefined]);
  assert.deepEqual(await prepareIdPair(undefined, file), [undefined, file]);
  assert.deepEqual(await prepareIdPair(), [undefined, undefined]);
});

test('the source limit applies before image processing, including a single replacement', async () => {
  const tooLarge = image(5 * 1024 * 1024 + 1);
  await assert.rejects(prepareIdPair(tooLarge, image(1)), /5 MB/);
  await assert.rejects(prepareIdPair(undefined, tooLarge), /5 MB/);
  await assert.rejects(prepareSingleUpload(tooLarge), /5 MB/);
});

test('oversized mislabeled images cannot be converted to bypass file validation', async () => {
  await assert.rejects(prepareIdPair(image(3_000_000), image(3_000_000)), /valid JPG or PNG/);
});

test('multipart framing and extra fields count toward the transport limit', async () => {
  const form = new FormData();
  form.append('file', image(4_300_000));
  form.append('verificationToken', 'x'.repeat(100_000));
  await assert.rejects(checkedBody(form), /too large/);
});

test('unrelated small documents remain unchanged and PDFs are never rasterized', async () => {
  const pdf = size => new File([new Uint8Array(size)], 'sample.pdf', { type: 'application/pdf' });
  const file = pdf(100);
  assert.equal(await prepareSingleUpload(file), file);
  await assert.rejects(prepareSingleUpload(pdf(4_600_000)), /smaller file/);
});
