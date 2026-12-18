import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateProtectedRouteAccess } from '../../components/ProtectedRoute';

describe('Admin My Account Route & Portal Context Isolation (Bug 2)', () => {
  const adminSrcDir = path.resolve(__dirname, '../..');

  it('keeps an authenticated allowlisted ADMIN user inside /admin/account even with a linked student profile', () => {
    const decision = evaluateProtectedRouteAccess({
      authState: 'AUTHENTICATED',
      profileState: 'RESOLVED',
      isSessionValid: true,
      hasError: false,
      user: {
        id: 'admin-dual-1',
        email: 'admin@example.com',
      } as any,
      role: 'ADMIN',
      status: 'ACTIVE',
      isAllowlisted: true,
    });

    expect(decision).toBe('ALLOW');
  });

  it('preserves admin route guard rejection when account is non-admin, suspended, or not allowlisted', () => {
    expect(
      evaluateProtectedRouteAccess({
        authState: 'UNAUTHENTICATED',
        profileState: 'IDLE',
        isSessionValid: false,
        hasError: false,
        user: null,
        role: null,
        status: null,
        isAllowlisted: false,
      })
    ).toBe('REDIRECT_LOGIN');

    expect(
      evaluateProtectedRouteAccess({
        authState: 'AUTHENTICATED',
        profileState: 'RESOLVED',
        isSessionValid: true,
        hasError: false,
        user: { id: 'stu-1', email: 'student@example.com' } as any,
        role: 'STUDENT',
        status: 'ACTIVE',
        isAllowlisted: false,
      })
    ).toBe('REDIRECT_ACCESS_DENIED');

    expect(
      evaluateProtectedRouteAccess({
        authState: 'AUTHENTICATED',
        profileState: 'RESOLVED',
        isSessionValid: true,
        hasError: false,
        user: { id: 'adm-1', email: 'admin@example.com' } as any,
        role: 'ADMIN',
        status: 'ACTIVE',
        isAllowlisted: false,
      })
    ).toBe('REDIRECT_ACCESS_DENIED');
  });

  it('registers /admin/account and /admin/profile inside AdminLayout protected routes in App.tsx', () => {
    const appSource = fs.readFileSync(path.join(adminSrcDir, 'App.tsx'), 'utf8');
    expect(appSource).toContain("import('./pages/Account')");
    expect(appSource).toContain('<Route path="account" element={<AdminAccount />} />');
    expect(appSource).toContain('<Route path="profile" element={<Navigate to="/admin/account" replace />} />');
    expect(appSource).toContain('<Route path="/account" element={<Navigate to="/admin/account" replace />} />');
    expect(appSource).toContain('<Route path="/profile" element={<Navigate to="/admin/account" replace />} />');
  });

  it('points My Account navigation links in AdminHeader and AdminSidebar to /admin/account without student portal redirects', () => {
    const headerSource = fs.readFileSync(
      path.join(adminSrcDir, 'components/layout/AdminHeader.tsx'),
      'utf8'
    );
    const sidebarSource = fs.readFileSync(
      path.join(adminSrcDir, 'components/layout/AdminSidebar.tsx'),
      'utf8'
    );
    const accountSource = fs.readFileSync(
      path.join(adminSrcDir, 'pages/Account/index.tsx'),
      'utf8'
    );

    expect(headerSource).toContain('to="/admin/account"');
    expect(headerSource).toContain('My Account');
    expect(headerSource).not.toContain('localhost:5174');
    expect(headerSource).not.toContain('kits-akshar-eos.web.app');

    expect(sidebarSource).toContain('to="/admin/account"');
    expect(sidebarSource).toContain('My Account');
    expect(sidebarSource).not.toContain('localhost:5174');
    expect(sidebarSource).not.toContain('kits-akshar-eos.web.app');

    expect(accountSource).toContain('to="/admin"');
    expect(accountSource).toContain('Back to Dashboard');
    expect(accountSource).not.toContain('localhost:5174');
    expect(accountSource).not.toContain('kits-akshar-eos.web.app');
  });
});
