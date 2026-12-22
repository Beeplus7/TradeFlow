import { Redirect, useLocalSearchParams } from 'expo-router';

export default function SettingsRedirect() {
  const params = useLocalSearchParams<{ checkout?: string; plan?: string }>();
  const query = new URLSearchParams({ section: 'system' });
  if (params.checkout) query.set('checkout', String(params.checkout));
  if (params.plan) query.set('plan', String(params.plan));
  return <Redirect href={`/app/account?${query.toString()}` as never} />;
}
