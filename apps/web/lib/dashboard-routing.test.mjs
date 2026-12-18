import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = readFileSync(filename, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  module._compile(compiled.outputText, filename);
};

const {
  canAccessOrganizerRoute,
  defaultDashboardPath,
  dashboardLinkForRoles,
  dashboardLinksForRoles,
} = require('./dashboard-routing.ts');

test('students get the student dashboard in primary navigation', () => {
  assert.deepEqual(dashboardLinkForRoles(['STUDENT']), {
    href: '/dashboard',
    label: 'My Dashboard',
  });
  assert.equal(defaultDashboardPath(['STUDENT']), '/dashboard');
});

test('organizers get the organizer dashboard, including when they also have STUDENT', () => {
  assert.deepEqual(dashboardLinkForRoles(['STUDENT', 'ORGANIZER']), {
    href: '/organizer',
    label: 'Organizer dashboard',
  });
  assert.equal(defaultDashboardPath(['STUDENT', 'ORGANIZER']), '/organizer');
});

test('admins keep the existing admin dashboard as the primary destination', () => {
  assert.deepEqual(dashboardLinkForRoles(['ADMIN']), { href: '/admin', label: 'Admin' });
  assert.deepEqual(dashboardLinksForRoles(['ADMIN', 'ORGANIZER']), [
    { href: '/admin', label: 'Admin' },
    { href: '/organizer', label: 'Organizer dashboard' },
  ]);
  assert.equal(defaultDashboardPath(['ADMIN', 'ORGANIZER']), '/admin');
});

test('students and admins alone are denied organizer routes, while organizers can access them', () => {
  assert.equal(canAccessOrganizerRoute(['STUDENT']), false);
  assert.equal(canAccessOrganizerRoute(['ADMIN']), false);
  assert.equal(canAccessOrganizerRoute(['ORGANIZER']), true);
  assert.equal(canAccessOrganizerRoute(['STUDENT', 'ORGANIZER']), true);
});

test('roles without a dashboard do not get a dashboard navigation item', () => {
  assert.equal(dashboardLinkForRoles(['STAFF']), null);
  assert.deepEqual(dashboardLinksForRoles(['STAFF']), []);
  assert.equal(defaultDashboardPath(['STAFF']), '/');
});
