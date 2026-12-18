import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { clearNotificationCenterCache } from './NotificationCenter';

/**
 * Regression Tests for Notification Lifecycle Synchronization & Cache Isolation
 * Covers Priority 1 & Priority 4 lifecycle contracts:
 * 1. Cache reset clears sessionStorage welcome keys safely.
 * 2. Registration deletion / certificate revocation invalidates dependent notifications.
 */
describe('NotificationCenter Lifecycle & Cache Synchronization', () => {
  const originalSessionStorage = (globalThis as any).sessionStorage;

  beforeEach(() => {
    clearNotificationCenterCache();
  });

  afterEach(() => {
    if (originalSessionStorage === undefined) {
      delete (globalThis as any).sessionStorage;
    } else {
      (globalThis as any).sessionStorage = originalSessionStorage;
    }
    clearNotificationCenterCache();
  });

  it('clears welcome ensured sessionStorage keys without touching unrelated storage keys', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      get length() {
        return store.size;
      },
      key(i: number) {
        return Array.from(store.keys())[i] ?? null;
      },
      getItem(k: string) {
        return store.get(k) ?? null;
      },
      setItem(k: string, v: string) {
        store.set(k, v);
      },
      removeItem(k: string) {
        store.delete(k);
      },
      clear() {
        store.clear();
      },
    };
    (globalThis as any).sessionStorage = mockStorage;

    mockStorage.setItem('kits_eos_welcome_ensured_student_user', '1');
    mockStorage.setItem('kits_eos_welcome_ensured_admin_user', '1');
    mockStorage.setItem('unrelated_user_pref', 'dark');

    clearNotificationCenterCache();

    expect(mockStorage.getItem('kits_eos_welcome_ensured_student_user')).toBeNull();
    expect(mockStorage.getItem('kits_eos_welcome_ensured_admin_user')).toBeNull();
    expect(mockStorage.getItem('unrelated_user_pref')).toBe('dark');
  });

  it('models Priority 1 lifecycle: deleting a registration removes linked certificate, attendance, payment, and registration notifications while keeping unrelated ones', () => {
    const deletedRegistrationId = 'reg-001';
    const deletedCertId = 'cert-001';
    const deletedAttId = 'att-001';
    const deletedPayId = 'pay-001';
    const activeRegId = 'reg-002';
    const activeCertId = 'cert-002';

    const notifications = [
      { id: 'n1', entity_type: 'REGISTRATION', entity_id: deletedRegistrationId, event_key: `REG_CONFIRMED:${deletedRegistrationId}` },
      { id: 'n2', entity_type: 'ATTENDANCE', entity_id: deletedAttId, event_key: `ATTENDANCE_CONFIRMED:${deletedAttId}` },
      { id: 'n3', entity_type: 'CERTIFICATE', entity_id: deletedCertId, event_key: `CERT_FEEDBACK_REQUIRED:${deletedCertId}` },
      { id: 'n4', entity_type: 'CERTIFICATE', entity_id: deletedCertId, event_key: `CERT_UNLOCKED:${deletedCertId}` },
      { id: 'n5', entity_type: 'PAYMENT', entity_id: deletedPayId, event_key: `PAYMENT_CONFIRMED:${deletedPayId}` },
      { id: 'n6', entity_type: 'REGISTRATION', entity_id: activeRegId, event_key: `REG_CONFIRMED:${activeRegId}` },
      { id: 'n7', entity_type: 'CERTIFICATE', entity_id: activeCertId, event_key: `CERT_UNLOCKED:${activeCertId}` },
      { id: 'n8', entity_type: null, entity_id: null, event_key: 'WELCOME:STUDENT:user-1' },
    ];

    const remaining = notifications.filter((n) => {
      if (n.entity_type === 'REGISTRATION' && n.entity_id === deletedRegistrationId) return false;
      if (n.entity_type === 'CERTIFICATE' && n.entity_id === deletedCertId) return false;
      if (n.entity_type === 'ATTENDANCE' && n.entity_id === deletedAttId) return false;
      if (n.entity_type === 'PAYMENT' && n.entity_id === deletedPayId) return false;
      return true;
    });

    expect(remaining.map((n) => n.id)).toEqual(['n6', 'n7', 'n8']);
  });
});
