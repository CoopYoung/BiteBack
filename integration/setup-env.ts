const required = ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];

for (const name of required) {
  if (!process.env[name]) {
    throw new Error(
      `Missing ${name}. Start the local stack with \`npx supabase start\`, then run \`npm run test:integration\`.`
    );
  }
}
