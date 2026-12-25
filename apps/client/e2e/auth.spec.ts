import { expect, test } from '@playwright/test';
import { AuthPage } from './pages/auth.page';
import { fakeAccessToken, mockApi, mockUser } from './support/mock-api';

test.describe('Authentication', () => {
  test('sign in page loads', async ({ page }) => {
    await mockApi(page, { language: 'en' });
    const auth = new AuthPage(page);
    await auth.gotoSignIn();

    await expect(auth.getEmailField()).toBeVisible();
    // Password field hidden until email filled (progressive disclosure)
    await expect(auth.getPasswordField()).not.toBeVisible();
  });

  test('password field appears after email is filled', async ({ page }) => {
    await mockApi(page, { language: 'en' });
    const auth = new AuthPage(page);
    await auth.gotoSignIn();

    await auth.getEmailField().fill('user@example.com');
    await expect(auth.getPasswordField()).toBeVisible();
  });

  test('forgot password link is visible after email filled', async ({
    page,
  }) => {
    await mockApi(page, { language: 'en' });
    const auth = new AuthPage(page);
    await auth.gotoSignIn();

    await auth.getEmailField().fill('user@example.com');
    await expect(auth.getForgotPasswordLink()).toBeVisible();
  });

  test('sign in button enables after correcting an invalid email', async ({
    page,
  }) => {
    await mockApi(page, { language: 'en' });
    const auth = new AuthPage(page);
    await auth.gotoSignIn();

    await auth.getEmailField().fill('k.');
    await auth.getEmailField().fill('user@example.com');
    await auth.getPasswordField().fill('password');

    await expect(auth.getSignInButton()).toBeEnabled();
  });

  test('sign up link is present', async ({ page }) => {
    await mockApi(page, { language: 'en' });
    const auth = new AuthPage(page);
    await auth.gotoSignIn();

    await expect(auth.getSignUpLink()).toBeVisible();
  });

  test('forgot password page shows success state after submission', async ({
    page,
  }) => {
    await mockApi(page, {
      language: 'en',
      graphql: {
        RequestPasswordReset: { requestPasswordReset: { message: 'sent' } },
      },
    });
    const auth = new AuthPage(page);
    await auth.submitForgotPassword('user@example.com');

    await expect(auth.getSuccessCheckIcon()).toBeVisible({ timeout: 5000 });
  });

  test('invalid credentials show error toast', async ({ page }) => {
    // No SignIn handler: the mock answers `data: null`, like a rejected login.
    await mockApi(page, { language: 'en' });
    const auth = new AuthPage(page);
    await auth.signIn('wrong@example.com', 'wrongpassword');

    await expect(page.locator('[data-sonner-toast]').first()).toBeVisible({
      timeout: 5000,
    });
  });

  test('redirect to home after successful sign in', async ({ page }) => {
    await mockApi(page, {
      language: 'en',
      graphql: {
        SignIn: {
          signin: {
            accessToken: fakeAccessToken(),
            expiresIn: 900,
            user: mockUser,
          },
        },
      },
    });
    const auth = new AuthPage(page);
    await auth.signIn('test@example.com', 'password');

    await page.waitForURL('/');
    await expect(page).toHaveURL('/');
  });
});
