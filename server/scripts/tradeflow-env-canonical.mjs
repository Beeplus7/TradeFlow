import fs from 'node:fs';

const path = '.env';
if (!fs.existsSync(path)) process.exit(1);
let text = fs.readFileSync(path, 'utf8');
const get = (key) => text.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1]?.trim() ?? '';
const set = (key, val) => {
  if (!val) return;
  const line = `${key}=${val}`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  text = re.test(text) ? text.replace(re, line) : `${text.trimEnd()}\n${line}\n`;
};
set('NEXT_PUBLIC_SUPABASE_URL', get('NEXT_PUBLIC_SUPABASE_URL') || get('EXPO_PUBLIC_SUPABASE_URL'));
set(
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  get('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') ||
    get('EXPO_PUBLIC_SUPABASE_ANON_KEY') ||
    get('SUPABASE_PUBLISHABLE_KEY'),
);
fs.writeFileSync(path, text);
console.log('canonical NEXT_PUBLIC_* mirrored in .env');