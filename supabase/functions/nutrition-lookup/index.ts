import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import { handleNutritionLookupRequest } from '../../../lib/nutritionLookupHandler.ts';
import { matchFromCacheRow, type NutritionMatch } from '../../../lib/usdaNutrition.ts';

function env(name: string): string | undefined {
  return Deno.env.get(name) ?? undefined;
}

function clients(authHeader: string | null) {
  const url = env('SUPABASE_URL') ?? '';
  const anon = env('SUPABASE_ANON_KEY') ?? '';
  const service = env('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const userClient = createClient(url, anon, {
    global: { headers: authHeader ? { Authorization: authHeader } : {} },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { userClient, admin };
}

Deno.serve((req) =>
  handleNutritionLookupRequest(req, {
    getEnv: env,
    fetch,
    getUser: async (authHeader) => {
      if (!authHeader) return null;
      const { userClient } = clients(authHeader);
      const { data, error } = await userClient.auth.getUser();
      if (error || !data.user?.id) return null;
      return { id: data.user.id };
    },
    readCache: async (normalizedName) => {
      const { admin } = clients(null);
      const { data, error } = await admin
        .from('nutrition_lookups')
        .select(
          'food_description, fdc_id, calories_per_serving, protein_g, carbs_g, fat_g, data_type, confidence',
        )
        .eq('normalized_name', normalizedName)
        .maybeSingle();
      if (error || !data) return null;
      return matchFromCacheRow(data as Record<string, unknown>);
    },
    writeCache: async (normalizedName, match: NutritionMatch) => {
      const { admin } = clients(null);
      const { error } = await admin.rpc('upsert_nutrition_lookup', {
        p_normalized_name: normalizedName,
        p_food_description: match.description,
        p_fdc_id: match.fdcId,
        p_calories_per_serving: match.calories,
        p_protein_g: match.protein ?? null,
        p_carbs_g: match.carbs ?? null,
        p_fat_g: match.fat ?? null,
        p_data_type: match.dataType,
        p_confidence: match.confidence,
      });
      if (error) throw new Error('cache write failed');
    },
    logFailure: async (userId, message) => {
      const { admin } = clients(null);
      await admin.from('app_errors').insert({
        user_id: userId,
        message: message.slice(0, 500),
        screen: 'nutrition-lookup',
        platform: 'edge',
      });
    },
  }),
);
