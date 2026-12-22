import { Redirect } from 'expo-router';

export default function ProfileRedirect() {
  return <Redirect href={'/app/account?section=profile' as never} />;
}
