import { NextResponse } from 'next/server';
import { verifyIdentityWithOcr } from '@/lib/identityOcr.server';
import { supabaseAdmin } from '@/lib/supabaseClient';
import { loadAccountRequestForResubmission, parseAccountRequestValidIdUrls } from '@/lib/accountResubmissionTokens.server';

export const runtime = 'nodejs';

// Only follow a saved side selected by the authenticated correction record.
// Never accept a download URL from the multipart request.
async function savedImage(value, side) {
  const unavailable = () => Object.assign(new Error('Unable to load the saved ' + side + ' image. Please replace it.'), {
    code: 'SAVED_IMAGE_UNAVAILABLE', status: 422,
  });
  try {
    const url = new URL(value);
    const configured = process.env.CLOUDINARY_URL?.trim();
    const cloud = configured ? new URL(configured).hostname : process.env.CLOUDINARY_CLOUD_NAME?.trim();
    if (!cloud || url.origin !== 'https://res.cloudinary.com' || url.username || url.password ||
        url.search || url.hash || !url.pathname.startsWith('/' + cloud + '/image/upload/')) {
      throw unavailable();
    }
    const response = await fetch(url.href, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000) });
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const limit = 5 * 1024 * 1024;
    if (!response.ok || !['image/png', 'image/jpeg'].includes(type) || Number(response.headers.get('content-length')) > limit) {
      throw unavailable();
    }
    const parts = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > limit) throw unavailable();
      parts.push(chunk);
    }
    return new File(parts, side + (type === 'image/png' ? '.png' : '.jpg'), { type });
  } catch {
    throw unavailable();
  }
}

export async function POST(request) {
  try {
    const form = await request.formData();
    let primaryFile = form.get('primaryId');
    let reverseFile = form.get('reverseId');
    const token = form.get('resubmissionToken');
    if (token && (!primaryFile || !reverseFile)) {
      if (!supabaseAdmin) {
        return NextResponse.json({ data: null, error: 'Saved IDs are unavailable.' }, { status: 503 });
      }
      const lookup = await loadAccountRequestForResubmission(supabaseAdmin, token);
      if (!lookup.ok) return NextResponse.json({ data: null, error: lookup.error }, { status: lookup.status });
      const record = lookup.request;
      const urls = parseAccountRequestValidIdUrls(record.valid_id_urls);
      const saved = urls.length ? urls : parseAccountRequestValidIdUrls(record.valid_id_url);
      if (!primaryFile) primaryFile = await savedImage(record.valid_id_front_url || saved[0], 'front');
      if (!reverseFile) reverseFile = await savedImage(record.valid_id_back_url || saved[1], 'back');
    }
    const result = await verifyIdentityWithOcr({
      primaryFile,
      reverseFile,
      profile: {
        firstName: form.get('firstName'),
        lastName: form.get('lastName'),
        birthDate: form.get('birthDate'),
      },
    });

    if (!result.ok) {
      return NextResponse.json(
        { data: result, error: result.message },
        { status: result.code === 'SECOND_SIDE_REQUIRED' ? 422 : 400 },
      );
    }
    return NextResponse.json({ data: result.data, error: null });
  } catch (error) {
    console.error('Identity OCR verification error:', {
      code: error?.code || 'OCR_ERROR',
      message: error?.message || 'Identity OCR failed.',
    });
    return NextResponse.json(
      { data: { code: error?.code || 'OCR_ERROR' }, error: error?.message || 'Identity OCR failed.' },
      { status: Number(error?.status) || 500 },
    );
  }
}
