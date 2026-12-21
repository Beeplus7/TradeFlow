import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Redirect, useFocusEffect } from 'expo-router';
import { ScreenFrame } from '../../src/components/layout/ScreenFrame';
import { useAuth } from '../../src/lib/auth/AuthProvider';
import { ensureBilling } from '../../src/lib/os/billing';
import { ensureConnection } from '../../src/lib/os/connect';
import { fetchProfile, updateProfileDisplayName } from '../../src/lib/os/profile';
import type { Profile } from '../../src/types/db';
import { colors } from '../../src/theme/colors';

export default function ProfileScreen() {
  const { user, loading } = useAuth();
  const [boot, setBoot] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [plan, setPlan] = useState('—');
  const [venue, setVenue] = useState('—');
  const [displayDraft, setDisplayDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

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
      ])
        .then(([p, b, c]) => {
          setProfile(p);
          setDisplayDraft(p?.display_name ?? '');
          setPlan(`${b.plan} · ${b.status}`);
          setVenue(`${c.venue} · paper`);
        })
        .finally(() => setBoot(false));
    }, [user]),
  );

  const onSaveDisplayName = async () => {
    if (!user) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      const next = await updateProfileDisplayName(user.id, displayDraft);
      setProfile(next);
      setSaveMsg('Saved — UPRM header uses profiles.display_name on next desk poll.');
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : 'save_failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading || boot) {
    return (
      <View style={styles.boot}>
        <ActivityIndicator color={colors.gold} />
      </View>
    );
  }
  if (!user) return <Redirect href="/app/login" />;

  const rows = [
    ['Email', user.email ?? '—'],
    ['ClearID', profile?.clear_id ?? '—'],
    ['Risk', profile?.risk_profile ? `${profile.risk_profile} · ${profile.risk_pct}%` : '—'],
    ['Experience', profile?.experience_level ?? '—'],
    ['Exchange', venue],
    ['Plan', plan],
    ['Onboarding', profile?.onboarding_complete ? 'COMPLETE' : 'PENDING'],
  ];

  return (
    <ScreenFrame maxWidth={560}>
      <Text style={styles.kicker}>PROFILE</Text>
      <Text style={styles.title}>Account</Text>

      <View style={styles.editBlock} testID="profile-display-name-form">
        <Text style={styles.k}>Display name</Text>
        <TextInput
          style={styles.input}
          value={displayDraft}
          onChangeText={setDisplayDraft}
          placeholder="Your name on UPRM & desk"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="words"
          testID="profile-display-name-input"
        />
        <Pressable
          style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
          onPress={() => void onSaveDisplayName()}
          disabled={saving || !displayDraft.trim()}
          testID="profile-display-name-save"
        >
          <Text style={styles.saveBtnText}>{saving ? 'Saving…' : 'Save display name'}</Text>
        </Pressable>
        {saveMsg ? <Text style={styles.saveMsg}>{saveMsg}</Text> : null}
      </View>

      <View style={styles.list}>
        {rows.map(([k, v]) => (
          <View key={k} style={styles.row}>
            <Text style={styles.k}>{k}</Text>
            <Text style={styles.v}>{v}</Text>
          </View>
        ))}
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  boot: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kicker: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    letterSpacing: 2,
    color: colors.gold,
  },
  title: {
    marginTop: 8,
    fontFamily: 'Montserrat_800ExtraBold',
    fontSize: 28,
    color: colors.white,
  },
  editBlock: {
    marginTop: 22,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  list: { marginTop: 22 },
  row: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  k: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 10,
    letterSpacing: 1.2,
    color: colors.gold,
  },
  v: {
    marginTop: 4,
    fontFamily: 'Inter_500Medium',
    color: colors.white,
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
  saveBtn: {
    marginTop: 12,
    alignSelf: 'flex-start',
    backgroundColor: colors.gold,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
  },
  saveBtnDisabled: { opacity: 0.5 },
  saveBtnText: {
    fontFamily: 'Montserrat_700Bold',
    fontSize: 14,
    color: colors.navy,
  },
  saveMsg: {
    marginTop: 10,
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
    color: colors.textMuted,
  },
});