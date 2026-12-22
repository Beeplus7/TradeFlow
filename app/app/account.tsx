import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Redirect, Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../../src/lib/auth/AuthProvider';
import {
  ensureMemberTokenFromSupabase,
  readMemberToken,
} from '../../src/lib/auth/memberDesk';
import { env } from '../../src/config/env';
import { fetchProfile, updateProfileDisplayName } from '../../src/lib/os/profile';
import {
  PLANS,
  ensureBilling,
  markCheckoutReturn,
  selectPlanPaper,
  startStripeCheckout,
  type BillingPrefs,
  type PlanId,
} from '../../src/lib/os/billing';
import { ensureConnection } from '../../src/lib/os/connect';
import type { Profile } from '../../src/types/db';
import { colors } from '../../src/theme/colors';

type Section = 'profile' | 'bank' | 'system' | 'signout';

const NAV: { id: Section; label: string }[] = [
  { id: 'profile', label: 'Profile' },
  { id: 'bank', label: 'Account / bank details' },
  { id: 'system', label: 'System settings' },
  { id: 'signout', label: 'Sign out' },
];

function asSection(value: string | string[] | undefined): Section {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === 'bank' || raw === 'system' || raw === 'signout') return raw;
  return 'profile';
}

async function memberApi(path: string, init?: RequestInit) {
  const token = readMemberToken() || (await ensureMemberTokenFromSupabase());
  if (!token) throw new Error('Sign in required');
  const base =
    env.apiBaseUrl.replace(/\/$/, '') ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

function bankMessage(code: string) {
  if (code === 'account_holder_required') return 'Enter the account holder name.';
  if (code === 'bank_name_required') return 'Enter the bank name.';
  if (code === 'sort_code_invalid') return 'Sort code needs 6 digits.';
  if (code === 'account_number_invalid') return 'Account number needs 6 to 10 digits.';
  return code;
}

export default function AccountScreen() {
  const { user, loading, signOut } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ section?: string; checkout?: string; plan?: string }>();
  const section = asSection(params.section);
  const { width } = useWindowDimensions();
  const wide = width >= 960;

  const [boot, setBoot] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [plan, setPlan] = useState('—');
  const [venue, setVenue] = useState('—');
  const [displayDraft, setDisplayDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [holder, setHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [sortCode, setSortCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankMsg, setBankMsg] = useState<string | null>(null);
  const [bankBusy, setBankBusy] = useState(false);
  const [billing, setBilling] = useState<BillingPrefs | null>(null);
  const [billingBusy, setBillingBusy] = useState(false);
  const [billingNote, setBillingNote] = useState<string | null>(null);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminEmails, setAdminEmails] = useState<{ email: string; locked?: boolean }[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminMsg, setAdminMsg] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!user) {
        setBoot(false);
        return;
      }
      setBoot(true);
      Promise.all([
        fetchProfile(user.id),
        ensureBilling(user.id),
        ensureConnection(user.id),
        memberApi('/api/member/profile').catch(() => null),
        memberApi('/api/member/bank').catch(() => null),
      ])
        .then(async ([p, b, c, member, bank]) => {
          setProfile(p);
          setDisplayDraft(p?.display_name ?? '');
          let nextBilling = b;
          if (
            params.checkout === 'success' &&
            params.plan &&
            ['starter', 'pro', 'elite', 'hybrid'].includes(params.plan)
          ) {
            nextBilling = await markCheckoutReturn(user.id, params.plan as PlanId);
            setBillingNote(`Stripe checkout complete · ${params.plan} active (test).`);
          } else if (params.checkout === 'cancelled') {
            setBillingNote('Checkout cancelled — no charge.');
          }
          setBilling(nextBilling);
          setPlan(`${nextBilling.plan} · ${nextBilling.status}`);
          setVenue(`${c.venue} · paper`);
          const admin = Boolean(member?.profile?.admin);
          setIsAdmin(admin);
          if (admin) {
            const access = await memberApi('/api/admin/access').catch(() => null);
            setAdminEmails(access?.emails || []);
          }
          const saved = bank?.bank;
          if (saved) {
            setHolder(saved.account_holder || '');
            setBankName(saved.bank_name || '');
            setSortCode(saved.sort_code || '');
            setAccountNumber(saved.account_number || '');
          }
        })
        .finally(() => setBoot(false));
    }, [user, params.checkout, params.plan]),
  );

  if (!loading && !user) return <Redirect href="/app/login" />;

  const open = (id: Section) => {
    router.replace(`/app/account?section=${id}` as never);
  };

  const active = NAV.find((item) => item.id === section) ?? NAV[0];

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false, title: 'Account' }} />
      <View style={[styles.frame, wide ? styles.frameWide : null]}>
        <View style={[styles.nav, wide ? styles.navWide : null]}>
          <Text style={styles.navKicker}>ACCOUNT</Text>
          <Text style={styles.navName} numberOfLines={1}>
            {profile?.display_name || user?.email?.split('@')[0] || 'Member'}
          </Text>
          <Text style={styles.navEmail} numberOfLines={1}>
            {user?.email || 'Signed in'}
          </Text>
          <View style={wide ? styles.navList : styles.navRow}>
            {NAV.map((item) => {
              const on = item.id === section;
              const danger = item.id === 'signout';
              return (
                <Pressable
                  key={item.id}
                  onPress={() => open(item.id)}
                  style={[
                    styles.navItem,
                    on && styles.navItemOn,
                    danger && !on && styles.navItemDanger,
                  ]}
                >
                  <Text style={[styles.navLabel, on && styles.navLabelOn, danger && !on && styles.navLabelDanger]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <ScrollView style={styles.main} contentContainerStyle={styles.mainInner}>
          <Text style={styles.kicker}>TRADEFLOW ACCOUNT</Text>
          <Text style={styles.title}>{active.label}</Text>
          {boot || loading ? (
            <ActivityIndicator color={colors.gold} style={{ marginTop: 28 }} />
          ) : section === 'profile' ? (
            <View>
              <Text style={styles.sub}>The name on your desk, and the password for this sign-in.</Text>
              <View style={styles.card}>
                <Text style={styles.label}>Display name</Text>
                <TextInput
                  style={styles.input}
                  value={displayDraft}
                  onChangeText={setDisplayDraft}
                  placeholder="Your name"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="words"
                />
                <Pressable
                  style={[styles.goldBtn, saving && styles.disabled]}
                  disabled={saving}
                  onPress={() => {
                    if (!user) return;
                    const name = displayDraft.trim();
                    if (!name) {
                      setSaveMsg('Display name is required.');
                      return;
                    }
                    setSaving(true);
                    setSaveMsg(null);
                    void memberApi('/api/member/profile', {
                      method: 'POST',
                      body: JSON.stringify({ display_name: name }),
                    })
                      .then(() => updateProfileDisplayName(user.id, name))
                      .then((next) => {
                        setProfile(next);
                        setSaveMsg('Saved. The desk picks this up on the next refresh.');
                      })
                      .catch((e) => setSaveMsg(e instanceof Error ? e.message : 'save_failed'))
                      .finally(() => setSaving(false));
                  }}
                >
                  <Text style={styles.goldBtnText}>{saving ? 'Saving…' : 'Save display name'}</Text>
                </Pressable>
                {saveMsg ? <Text style={styles.note}>{saveMsg}</Text> : null}
              </View>

              <View style={styles.card}>
                <Text style={styles.label}>Password</Text>
                <TextInput style={styles.input} value={currentPassword} onChangeText={setCurrentPassword} placeholder="Current password" placeholderTextColor={colors.textMuted} secureTextEntry autoCapitalize="none" />
                <TextInput style={styles.input} value={newPassword} onChangeText={setNewPassword} placeholder="New password · min 8 characters" placeholderTextColor={colors.textMuted} secureTextEntry autoCapitalize="none" />
                <TextInput style={styles.input} value={confirmPassword} onChangeText={setConfirmPassword} placeholder="Confirm new password" placeholderTextColor={colors.textMuted} secureTextEntry autoCapitalize="none" />
                <Pressable
                  style={[styles.goldBtn, passwordBusy && styles.disabled]}
                  disabled={passwordBusy}
                  onPress={() => {
                    void (async () => {
                      setPasswordMsg(null);
                      if (newPassword.length < 8) {
                        setPasswordMsg('New password must be at least 8 characters.');
                        return;
                      }
                      if (newPassword !== confirmPassword) {
                        setPasswordMsg('New password and confirmation do not match.');
                        return;
                      }
                      setPasswordBusy(true);
                      try {
                        await memberApi('/api/member/password', {
                          method: 'POST',
                          body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
                        });
                        setCurrentPassword('');
                        setNewPassword('');
                        setConfirmPassword('');
                        setPasswordMsg('Password updated. Use it at the next sign-in.');
                      } catch (e) {
                        setPasswordMsg(e instanceof Error ? e.message : 'password_update_failed');
                      } finally {
                        setPasswordBusy(false);
                      }
                    })();
                  }}
                >
                  <Text style={styles.goldBtnText}>{passwordBusy ? 'Updating…' : 'Update password'}</Text>
                </Pressable>
                {passwordMsg ? <Text style={styles.note}>{passwordMsg}</Text> : null}
              </View>

              {[
                ['Email', user?.email ?? '—'],
                ['ClearID', profile?.clear_id ?? '—'],
                ['Risk', profile?.risk_profile ? `${profile.risk_profile} · ${profile.risk_pct}%` : '—'],
                ['Experience', profile?.experience_level ?? '—'],
                ['Exchange', venue],
                ['Plan', plan],
                ['Onboarding', profile?.onboarding_complete ? 'COMPLETE' : 'PENDING'],
              ].map(([k, v]) => (
                <View key={k} style={styles.fact}>
                  <Text style={styles.label}>{k}</Text>
                  <Text style={styles.factValue}>{v}</Text>
                </View>
              ))}
            </View>
          ) : section === 'bank' ? (
            <View>
              <Text style={styles.sub}>
                Used when unused TFC is refunded to you. Trading capital stays in your own exchange account.
              </Text>
              <View style={styles.card}>
                <Text style={styles.label}>Account holder</Text>
                <TextInput style={styles.input} value={holder} onChangeText={setHolder} placeholder="Name on the account" placeholderTextColor={colors.textMuted} autoCapitalize="words" />
                <Text style={styles.label}>Bank name</Text>
                <TextInput style={styles.input} value={bankName} onChangeText={setBankName} placeholder="Bank" placeholderTextColor={colors.textMuted} autoCapitalize="words" />
                <Text style={styles.label}>Sort code</Text>
                <TextInput style={styles.input} value={sortCode} onChangeText={(v) => setSortCode(v.replace(/\D/g, '').slice(0, 6))} placeholder="6 digits" placeholderTextColor={colors.textMuted} keyboardType="number-pad" />
                <Text style={styles.label}>Account number</Text>
                <TextInput style={styles.input} value={accountNumber} onChangeText={(v) => setAccountNumber(v.replace(/\D/g, '').slice(0, 10))} placeholder="6 to 10 digits" placeholderTextColor={colors.textMuted} keyboardType="number-pad" />
                <Pressable
                  style={[styles.goldBtn, bankBusy && styles.disabled]}
                  disabled={bankBusy}
                  onPress={() => {
                    const holderName = holder.trim();
                    const bank = bankName.trim();
                    const sort = sortCode.replace(/\D/g, '');
                    const number = accountNumber.replace(/\D/g, '');
                    if (holderName.length < 2) {
                      setBankMsg('Enter the account holder name.');
                      return;
                    }
                    if (bank.length < 2) {
                      setBankMsg('Enter the bank name.');
                      return;
                    }
                    if (sort.length !== 6) {
                      setBankMsg('Sort code needs 6 digits.');
                      return;
                    }
                    if (number.length < 6 || number.length > 10) {
                      setBankMsg('Account number needs 6 to 10 digits.');
                      return;
                    }
                    setBankBusy(true);
                    setBankMsg(null);
                    void memberApi('/api/member/bank', {
                      method: 'POST',
                      body: JSON.stringify({
                        account_holder: holder,
                        bank_name: bankName,
                        sort_code: sortCode,
                        account_number: accountNumber,
                      }),
                    })
                      .then(() => setBankMsg('Bank details saved for this account.'))
                      .catch((e) => setBankMsg(bankMessage(e instanceof Error ? e.message : 'save_failed')))
                      .finally(() => setBankBusy(false));
                  }}
                >
                  <Text style={styles.goldBtnText}>{bankBusy ? 'Saving…' : 'Save bank details'}</Text>
                </Pressable>
                {bankMsg ? <Text style={styles.note}>{bankMsg}</Text> : null}
              </View>
            </View>
          ) : section === 'system' ? (
            <View>
              <Text style={styles.sub}>
                Current plan: {billing?.plan ?? '—'} · {billing?.status ?? 'paper'} · test mode
              </Text>
              <Text style={styles.section}>STRIPE CHECKOUT (TEST)</Text>
              {PLANS.map((p) => (
                <View key={p.id} style={[styles.card, billing?.plan === p.id && styles.cardOn]}>
                  <Text style={styles.planName}>{p.label} · {p.price}</Text>
                  <Text style={styles.note}>{p.blurb}</Text>
                  <View style={styles.row}>
                    <Pressable
                      style={[styles.goldBtn, billingBusy && styles.disabled]}
                      disabled={billingBusy}
                      onPress={() => {
                        setBillingBusy(true);
                        setBillingError(null);
                        void startStripeCheckout(p.id)
                          .then(() => setBillingNote('Opening Stripe Checkout…'))
                          .catch((e) => setBillingError(e instanceof Error ? e.message : 'Checkout failed'))
                          .finally(() => setBillingBusy(false));
                      }}
                    >
                      <Text style={styles.goldBtnText}>Pay with Stripe</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.ghostBtn, billingBusy && styles.disabled]}
                      disabled={billingBusy}
                      onPress={() => {
                        if (!user) return;
                        setBillingBusy(true);
                        void selectPlanPaper(user.id, p.id)
                          .then((next) => {
                            setBilling(next);
                            setBillingNote(`Paper preference · ${p.id} (no charge).`);
                          })
                          .catch((e) => setBillingError(e instanceof Error ? e.message : 'Save failed'))
                          .finally(() => setBillingBusy(false));
                      }}
                    >
                      <Text style={styles.ghostBtnText}>Paper only</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
              {billingNote ? <Text style={styles.note}>{billingNote}</Text> : null}
              {billingError ? <Text style={styles.error}>{billingError}</Text> : null}

              {isAdmin ? (
                <View style={styles.card}>
                  <Text style={styles.label}>Admin access</Text>
                  <Text style={styles.note}>Add another admin by email. Owner emails stay locked.</Text>
                  {adminEmails.map((row) => (
                    <View key={row.email} style={styles.fact}>
                      <Text style={styles.factValue}>{row.email}</Text>
                      {row.locked ? (
                        <Text style={styles.label}>OWNER</Text>
                      ) : (
                        <Pressable
                          onPress={() => {
                            void memberApi('/api/admin/access/revoke', {
                              method: 'POST',
                              body: JSON.stringify({ email: row.email }),
                            })
                              .then((r) => {
                                setAdminEmails(r.emails || []);
                                setAdminMsg(`Removed ${row.email}`);
                              })
                              .catch((e) => setAdminMsg(e instanceof Error ? e.message : 'revoke_failed'));
                          }}
                        >
                          <Text style={styles.note}>Remove</Text>
                        </Pressable>
                      )}
                    </View>
                  ))}
                  <TextInput
                    style={styles.input}
                    value={newAdminEmail}
                    onChangeText={setNewAdminEmail}
                    placeholder="new.admin@email.com"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="none"
                    keyboardType="email-address"
                  />
                  <Pressable
                    style={styles.goldBtn}
                    onPress={() => {
                      void memberApi('/api/admin/access', {
                        method: 'POST',
                        body: JSON.stringify({ email: newAdminEmail }),
                      })
                        .then((r) => {
                          setAdminEmails(r.emails || []);
                          setNewAdminEmail('');
                          setAdminMsg('Admin access granted. They sign in with that email.');
                        })
                        .catch((e) => setAdminMsg(e instanceof Error ? e.message : 'grant_failed'));
                    }}
                  >
                    <Text style={styles.goldBtnText}>Grant admin access</Text>
                  </Pressable>
                  {adminMsg ? <Text style={styles.note}>{adminMsg}</Text> : null}
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.sub}>
                Sign out of {user?.email || 'this account'} on this browser. You can sign back in from the login page.
              </Text>
              <Pressable
                style={[styles.signOutBtn, signingOut && styles.disabled]}
                disabled={signingOut}
                onPress={() => {
                  setSigningOut(true);
                  void signOut().then(() => router.replace('/app/login' as never));
                }}
              >
                <Text style={styles.signOutText}>{signingOut ? 'Signing out…' : 'Sign out'}</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy },
  frame: { flex: 1 },
  frameWide: { flexDirection: 'row' },
  nav: {
    backgroundColor: colors.navyDeep,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 12,
  },
  navWide: {
    width: 280,
    borderBottomWidth: 0,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 22,
  },
  navKicker: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 10,
    letterSpacing: 1.6,
    color: colors.gold,
  },
  navName: {
    marginTop: 8,
    fontFamily: 'Montserrat_700Bold',
    fontSize: 18,
    color: colors.white,
  },
  navEmail: {
    marginTop: 2,
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
    color: colors.textMuted,
  },
  navList: { marginTop: 18, gap: 8 },
  navRow: { marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  navItem: {
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.04)',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  navItemOn: { backgroundColor: colors.gold },
  navItemDanger: { backgroundColor: 'rgba(224,90,90,0.12)' },
  navLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 14, color: colors.white },
  navLabelOn: { color: colors.navy },
  navLabelDanger: { color: '#F0A8A8' },
  main: { flex: 1 },
  mainInner: { paddingHorizontal: 22, paddingTop: 22, paddingBottom: 120, maxWidth: 820 },
  kicker: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    letterSpacing: 2,
    color: colors.gold,
  },
  title: {
    marginTop: 8,
    fontFamily: 'Montserrat_800ExtraBold',
    fontSize: 30,
    color: colors.white,
  },
  sub: {
    marginTop: 8,
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    lineHeight: 20,
    color: colors.textMuted,
  },
  section: {
    marginTop: 18,
    marginBottom: 8,
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    letterSpacing: 1.4,
    color: colors.gold,
  },
  card: {
    marginTop: 16,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.navyDeep,
    padding: 16,
  },
  cardOn: { borderColor: colors.gold },
  label: {
    marginTop: 10,
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 10,
    letterSpacing: 1.2,
    color: colors.gold,
  },
  input: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: 'Inter_500Medium',
    color: colors.white,
    backgroundColor: colors.navy,
  },
  goldBtn: {
    marginTop: 14,
    alignSelf: 'flex-start',
    backgroundColor: colors.gold,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  goldBtnText: { fontFamily: 'Montserrat_700Bold', fontSize: 14, color: colors.navy },
  ghostBtn: {
    marginTop: 14,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  ghostBtnText: { fontFamily: 'Inter_600SemiBold', fontSize: 14, color: colors.goldLight },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  disabled: { opacity: 0.5 },
  note: { marginTop: 10, fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textMuted },
  error: { marginTop: 10, fontFamily: 'Inter_600SemiBold', fontSize: 13, color: colors.danger },
  fact: {
    marginTop: 14,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  factValue: { marginTop: 4, fontFamily: 'Inter_500Medium', color: colors.white, fontSize: 15 },
  planName: { fontFamily: 'Montserrat_700Bold', color: colors.white, fontSize: 16 },
  signOutBtn: {
    marginTop: 16,
    alignSelf: 'flex-start',
    backgroundColor: '#8E1F1F',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  signOutText: { fontFamily: 'Montserrat_700Bold', color: colors.white, fontSize: 14 },
});
