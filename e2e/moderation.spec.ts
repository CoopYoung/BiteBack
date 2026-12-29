import { createClient } from '@supabase/supabase-js';
import { expect, test, type Page } from '@playwright/test';
import { skipOnboardingIfShown } from './skip-onboarding';

async function signUp(page: Page, username: string, email: string, password: string) {
  await page.goto('/');
  await page.getByText('Sign up', { exact: true }).click();
  await page.getByTestId('signup-username').fill(username);
  await page.getByTestId('signup-email').fill(email);
  await page.getByTestId('signup-password').fill(password);
  await page.getByTestId('signup-confirm').fill(password);
  await page.getByTestId('signup-submit').click();
  await skipOnboardingIfShown(page);
  await expect(page.getByTestId('home-username')).toBeVisible();
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/');
  await page.getByTestId('login-email').fill(email);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await skipOnboardingIfShown(page);
  await expect(page.getByTestId('home-username')).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByTestId('tab-profile').click();
  page.once('dialog', (dialog) => {
    void dialog.accept();
  });
  await page.getByTestId('profile-signout').click();
  await expect(page.getByTestId('login-email')).toBeVisible();
}

function nextDialogMessage(page: Page): Promise<string> {
  return new Promise((resolve) => {
    page.once('dialog', (dialog) => {
      const text = dialog.message();
      void dialog.accept().then(() => resolve(text));
    });
  });
}

test.describe('content moderation', () => {
  const stamp = Date.now().toString(36);
  const password = 'password123';
  const author = {
    username: `modauthor${stamp}`.slice(0, 20),
    email: `modauthor${stamp}@biteback.test`,
  };
  const reporter = {
    username: `modreporter${stamp}`.slice(0, 20),
    email: `modreporter${stamp}@biteback.test`,
  };
  const moderator = {
    username: `moderator${stamp}`.slice(0, 20),
    email: `moderator${stamp}@biteback.test`,
  };

  test('reports a post and lets a moderator review the queue', async ({ page }) => {
    await signUp(page, author.username, author.email, password);
    await page.getByTestId('tab-scan').click();
    await page.evaluate(() => {
      const original = EventTarget.prototype.dispatchEvent;
      EventTarget.prototype.dispatchEvent = function (event: Event) {
        if (this instanceof HTMLInputElement && this.type === 'file' && event.type === 'click') {
          return true;
        }
        return original.call(this, event);
      };
    });
    await page.getByTestId('scan-gallery-fallback').click();
    const fileInput = page.locator('input[type="file"]');
    await expect(fileInput).toBeAttached();
    await fileInput.setInputFiles('assets/images/icon.png');
    await page.getByTestId('results-restaurant').fill('Moderation Grill');
    await page.getByTestId('results-subtotal').fill('8');
    await page.getByTestId('results-total').fill('8');
    await page.getByTestId('results-calories').fill('800');
    const saved = nextDialogMessage(page);
    await page.getByTestId('results-save').click();
    expect(await saved).toContain('Receipt saved');
    await expect(page.getByTestId('meal-rating-card')).toBeVisible();
    await page.getByTestId('tab-home').click();
    await page.getByTestId('home-receipt-card').click();
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async () => undefined,
      });
    });
    const posted = page.waitForResponse(
      (response) =>
        response.url().includes('/rest/v1/posts') &&
        response.request().method() === 'POST' &&
        response.ok(),
    );
    await page.getByTestId('results-share').click();
    await posted;
    await page.getByTestId('tab-home').click();
    await expect(page.getByTestId('home-post-author').filter({ hasText: author.username })).toBeVisible();
    await signOut(page);

    await signUp(page, reporter.username, reporter.email, password);
    const reportPost = page.getByTestId('home-post-report').first();
    await expect(reportPost).toBeVisible();
    await reportPost.click();
    await expect(page.getByTestId('report-sheet')).toBeVisible();
    await page.getByTestId('report-reason-spam').click();
    const confirm = nextDialogMessage(page);
    await page.getByTestId('report-submit').click();
    expect(await confirm).toContain('Submit report');
    const thanks = nextDialogMessage(page);
    expect(await thanks).toContain('Report sent');
    await signOut(page);

    const url = process.env.EXPO_PUBLIC_SUPABASE_URL as string;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY as string;
    const admin = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    await signUp(page, moderator.username, moderator.email, password);
    const { data: profile, error } = await admin
      .from('users')
      .select('id')
      .eq('username', moderator.username)
      .single();
    expect(error).toBeNull();
    const granted = await admin.from('user_roles').insert({
      user_id: profile?.id,
      role: 'moderator',
    });
    expect(granted.error).toBeNull();

    await page.getByTestId('tab-profile').click();
    await expect(page.getByTestId('profile-moderation')).toBeVisible();
    await page.getByTestId('profile-moderation').click();
    await expect(page.getByTestId('moderation-queue')).toBeVisible();
    await expect(page.getByTestId('moderation-preview').first()).toBeVisible();
    await page.getByTestId('moderation-dismiss').first().click();
    await expect(page.getByTestId('moderation-empty')).toBeVisible();
  });
});
