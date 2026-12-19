import { Redirect } from 'expo-router';

/** Legacy alias — marketing suite is the site home. */
export default function MarketingSuitePage() {
  return <Redirect href="/" />;
}