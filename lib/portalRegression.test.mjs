import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const source = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/^import[\s\S]*?;\r?\n/gm, '').replace(/export /g, '');

test('staff cache isolates accounts, roles, sectors, and late responses', () => {
  let user = { id: 'admin', role: 'Admin', sector_access: [] };
  const ctx = vm.createContext({ window: { localStorage: { getItem: () => JSON.stringify(user) } } });
  vm.runInContext(source('./clientCache.js'), ctx);
  const adminKey = ctx.getAdminCacheKey('admin-residents:list');
  ctx.setClientCache(adminKey, ['private admin record']);
  user = { id: 'staff', role: 'PWD Coordinator', sector_access: ['pwd'] };
  const staffKey = ctx.getAdminCacheKey('admin-residents:list');
  assert.equal(ctx.getClientCache(staffKey), null);
  ctx.clearClientCache();
  ctx.setClientCache(adminKey, ['late admin response']);
  assert.equal(ctx.getClientCache(staffKey), null);
  ctx.setClientCache(staffKey, ['pwd record']);
  user.sector_access = ['solo_parent'];
  assert.equal(ctx.getClientCache(ctx.getAdminCacheKey('admin-residents:list')), null);
  user.role = 'Admin';
  assert.notEqual(ctx.getAdminCacheKey('admin-residents:list'), staffKey);
  user = null;
  assert.equal(ctx.getAdminCacheKey('admin-residents:list'), null);
  ctx.setClientCache(null, ['must not cache']);
  assert.equal(ctx.getClientCache(null), null);
});

test('beneficiary identity renders from server-provided context without localStorage', () => {
  const ctx = vm.createContext({ createContext: React.createContext, useContext: React.useContext });
  vm.runInContext(source('./beneficiaryIdentity.client.js') + '\nthis.identity = BeneficiaryIdentityContext;', ctx);
  const Consumer = () => React.createElement('span', null, ctx.useBeneficiaryResidentId());
  const render = id => renderToStaticMarkup(React.createElement(ctx.identity.Provider, { value: id }, React.createElement(Consumer)));
  assert.equal(render('resident-A'), '<span>resident-A</span>');
  assert.equal(render('resident-B'), '<span>resident-B</span>');
  assert.throws(() => render(null), /session has expired/);
});

async function patchStatus(from, to) {
  let updated = false;
  const row = { id: 'request-1', resident_id: 'resident-1', status: from };
  const db = { from() { const q = new Proxy({}, { get(_, key) {
    if (key === 'maybeSingle') return async () => ({ data: row });
    if (key === 'then') return resolve => resolve({ data: [], error: null });
    if (key === 'update') return () => { updated = true; throw new Error('Stop before any write'); };
    return () => q;
  } }); return q; } };
  const ctx = vm.createContext({ supabaseAdmin: db,
    requireStaffOrAdmin: async () => ({ ok: true, profile: { role: 'Admin' } }),
    rowMatchesSectorAccess: () => true,
    NextResponse: { json: (body, init) => ({ body, status: init?.status || 200 }) },
    console: { error() {} },
  });
  vm.runInContext(source('../app/api/assistance-requests/[id]/route.js'), ctx);
  const response = await ctx.PATCH({ json: async () => ({ status: to }) }, { params: Promise.resolve({ id: 'REQ-1' }) });
  return { response, updated };
}
for (const [from, to] of [['Pending','Released'], ['Resubmitted','Released'], ['Released','Pending'], ['Released','Approved'], ['Approved','Pending'], ['Rejected','Approved']]) {
  test('API blocks ' + from + ' -> ' + to + ' before writing', async () => {
    const { response, updated } = await patchStatus(from, to);
    assert.equal(response.status, 409);
    assert.equal(updated, false);
  });
}
for (const [from, to] of [['Pending','Approved'], ['Resubmitted','Rejected'], ['Approved','Released'], ['Rejected','Pending'], ['Incomplete','Pending'], ['Approved','Approved']]) {
  test('API accepts workflow ' + from + ' -> ' + to, async () => {
    const { updated } = await patchStatus(from, to);
    assert.equal(updated, true);
  });
}
