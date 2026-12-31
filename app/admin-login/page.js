'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import styles from '../login/login.module.css';
import { UnifiedLoginForm, Modal, Button } from '@/components';
import ConstellationBackground from '@/components/ConstellationBackground';
import { clearClientCache } from '@/lib/clientCache';
import { supabase } from '@/lib/supabaseClient';

const philippinesFloatingDateFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const philippinesFloatingTimeFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

export default function AdminLoginPage() {
  const [loading, setLoading] = useState(false);
  const [alertState, setAlertState] = useState({ open: false, title: '', message: '' });
  const [floatingPhilippinesTime, setFloatingPhilippinesTime] = useState(null);
  const router = useRouter();

  const openAlert = ({ title, message }) => {
    setAlertState({ open: true, title, message });
  };

  const closeAlert = () => {
    setAlertState((prev) => ({ ...prev, open: false }));
  };

  const clearPreviousPortalSession = async () => {
    clearClientCache();
    await fetch('/api/admin/session', {
      method: 'DELETE',
      credentials: 'include',
    }).catch(() => {});
    await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('adminUser');
    }
  };

  useEffect(() => {
    const updateTime = () => setFloatingPhilippinesTime(new Date());
    updateTime();
    const tickTimer = window.setInterval(updateTime, 1000);

    return () => {
      window.clearInterval(tickTimer);
    };
  }, []);

  const handleLogin = async ({ username, password }) => {
    setLoading(true);

    try {
      // Supabase persists one session per browser. Fully end the previous
      // Admin/coordinator identity before authenticating the selected account.
      await clearPreviousPortalSession();

      const { data, error } = await supabase.auth.signInWithPassword({
        email: username,
        password,
      });

      if (error) {
        openAlert({ title: 'Login failed', message: error.message });
        return;
      }

      // Resolve admin profile (and auto-repair legacy DB where public.users.id isn't linked to auth.users.id)
      const token = data?.session?.access_token;
      if (!token) {
        openAlert({ title: 'Login failed', message: 'Missing session. Please try again.' });
        await clearPreviousPortalSession();
        return;
      }

      const profileRes = await fetch('/api/admin/profile', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const profileJson = await profileRes.json().catch(() => ({}));
      const userData = profileJson?.data;

      if (!profileRes.ok || !userData) {
        const isMissingProfile = profileRes.status === 404;
        openAlert({
          title: isMissingProfile ? 'Account profile not found' : 'Login error',
          message: isMissingProfile
            ? (profileJson?.error || 'Please contact the administrator.')
            : (profileJson?.error || 'Unable to resolve staff/admin profile. Please try again.'),
        });
        await clearPreviousPortalSession();
        return;
      }

      if (userData.status !== 'Active') {
        openAlert({
          title: 'Account inactive',
          message: 'Your account has been deactivated. Please contact the administrator.',
        });
        await clearPreviousPortalSession();
        return;
      }

      // last_login is updated server-side in /api/admin/profile
      const sessionRes = await fetch('/api/admin/session', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const sessionJson = await sessionRes.json().catch(() => ({}));

      if (!sessionRes.ok || sessionJson?.error) {
        openAlert({
          title: 'Login failed',
          message: sessionJson?.error || 'Unable to create admin session. Please try again.',
        });
        await clearPreviousPortalSession();
        return;
      }

      const sessionUser = sessionJson?.data;
      if (
        String(sessionUser?.id || '') !== String(data.session.user.id)
        || String(sessionUser?.id || '') !== String(userData.id)
        || sessionUser?.role !== userData.role
      ) {
        await clearPreviousPortalSession();
        openAlert({
          title: 'Login failed',
          message: 'The authenticated account did not match the selected staff profile. Please sign in again.',
        });
        return;
      }

      // Store in localStorage for persistence
      if (typeof window !== 'undefined') {
        localStorage.setItem('adminUser', JSON.stringify(userData));
        sessionStorage.setItem('alaga-welcome-toast-pending', 'true');
      }

      router.push('/admin');
    } catch (error) {
      console.error('Login error:', error);
      await clearPreviousPortalSession();
      openAlert({
        title: 'Login error',
        message: error?.message || 'An error occurred during login. Please try again.',
      });
    } finally {
      setLoading(false);
    }
  };

  const floatingDateLabel = floatingPhilippinesTime
    ? philippinesFloatingDateFormatter.format(floatingPhilippinesTime)
    : 'Syncing Manila';
  const floatingTimeLabel = floatingPhilippinesTime
    ? philippinesFloatingTimeFormatter.format(floatingPhilippinesTime)
    : '--:-- --';

  return (
    <div className={styles.container}>
      <ConstellationBackground />
      <div className={styles.adminFloatingTimeChip} aria-live="polite" aria-label="Philippine Standard Time">
        <span className={styles.adminFloatingTimeDate}>{floatingDateLabel}</span>
        <strong>{floatingTimeLabel}</strong>
      </div>
      <button
        type="button"
        className={styles.backButton}
        onClick={() => router.push('/')}
      >
        <span className={styles.backIcon} aria-hidden="true"></span>
        <span className={styles.backLabel}>Back</span>
      </button>

      <div className={styles.adminPanel}>
        <div className={styles.adminHeader}>
          <Link href="/">
            <img src="/Brand.png" alt="Barangay Logo" className={styles.adminLogo} />
            <div className={styles.adminHeaderText}>
              <h1 className={styles.adminTitle}>Barangay Sta. Rita</h1>
              <p className={styles.adminSubtitle}>Administrator Login</p>
            </div>
          </Link>
        </div>

        <div className={styles.adminFormContainer}>
          <UnifiedLoginForm role="admin" onLogin={handleLogin} isSubmitting={loading} showTitle={false} />
        </div>
      </div>

      {/* Error / Info Modal */}
      <Modal
        isOpen={!!alertState.open}
        onClose={closeAlert}
        title={alertState.title || 'Message'}
        footer={
          <>
            <Button onClick={closeAlert}>OK</Button>
          </>
        }
      >
        <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{alertState.message}</p>
      </Modal>
    </div>
  );
}
