import fs from 'node:fs';
const base = process.argv[2] || 'http://localhost:3100';
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) throw new Error('This smoke check is restricted to localhost.');
const results = [];
async function check(path, expected, method = 'GET', redirect = '') {
  const started = performance.now();
  try {
    const response = await fetch(base + path, { method, redirect: 'manual', signal: AbortSignal.timeout(20000), ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}) });
    const body = await response.text();
    const passed = redirect ? (response.headers.get('location')?.includes(redirect) || body.includes('NEXT_REDIRECT;replace;' + redirect + ';')) : expected.includes(response.status);
    results.push({ path, method, status: response.status, passed: !!passed, ms: Math.round(performance.now()-started), expectation: redirect ? 'Login redirect to ' + redirect : expected.join('/') });
  } catch (error) { results.push({path, method, passed: false, error: error.message}); }
}
for (const p of ['/', '/signup', '/login', '/admin-login', '/account-requests/resubmit']) await check(p,[200]);
for (const p of ['/admin','/admin/analytics','/admin/residents','/admin/registration','/admin/assistance','/admin/assistance/requests','/admin/assistance/guidelines','/admin/beneficiary-id','/admin/reports','/admin/users','/admin/account-requests','/admin/renewal-requests','/admin/activity-logs']) await check(p,[], 'GET','/admin-login');
for (const p of ['/beneficiary/dashboard','/beneficiary/requests','/beneficiary/history','/beneficiary/profile','/beneficiary/activity-logs']) await check(p,[], 'GET','/login');
for (const p of ['/api/users','/api/residents','/api/account-requests','/api/admin/profile','/api/admin/analytics','/api/admin/staff-activity','/api/admin/renewal-requests','/api/assistance-requests','/api/assistance-requests/eligibility','/api/reports','/api/activity-logs','/api/documents/view','/api/beneficiary/profile','/api/beneficiary/profile-photo','/api/beneficiary-cards/me','/api/beneficiary/id-renewal','/api/cron/eligibility-reminders','/api/cron/beneficiary-id-renewals']) await check(p,[401]);
// Empty bodies fail validation/authentication before sending or creating anything.
for (const p of ['/api/account-requests','/api/beneficiary/login','/api/sms/otp/send','/api/sms/otp/verify','/api/signup/email-verification']) await check(p,[400],'POST');
for (const p of ['/api/admin/session','/api/beneficiary/oauth-login','/api/users','/api/admin/registration']) await check(p,[401],'POST');
await check('/api/health',[200]);
fs.mkdirSync('tmp/feature-audit',{recursive:true});
fs.writeFileSync('tmp/feature-audit/access-results.json', JSON.stringify({base, checkedAt:new Date().toISOString(), results},null,2));
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed)},null,2));
process.exitCode=results.every(r=>r.passed)?0:1;
