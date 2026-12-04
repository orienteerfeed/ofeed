import type { Page } from '@playwright/test';

export class AuthPage {
  constructor(private page: Page) {}

  async gotoSignIn() {
    await this.page.goto('/auth/signin');
  }

  async gotoSignUp() {
    await this.page.goto('/auth/signup');
  }

  async gotoForgotPassword() {
    await this.page.goto('/auth/forgot-password');
  }

  async signIn(email: string, password: string) {
    await this.gotoSignIn();

    // Email field is always visible
    await this.getEmailField().fill(email);

    // Password field appears after email is filled (progressive disclosure)
    await this.getPasswordField().fill(password);

    await this.getSignInButton().click();
  }

  async submitForgotPassword(email: string) {
    await this.gotoForgotPassword();
    await this.getEmailField().fill(email);
    await this.page.getByRole('button', { name: /reset password/i }).click();
  }

  isOnSignInPage() {
    return this.page.waitForURL('/auth/signin');
  }

  getPasswordField() {
    return this.page.getByLabel(/^password$/i);
  }

  getEmailField() {
    return this.page.getByLabel(/^email$/i);
  }

  getForgotPasswordLink() {
    return this.page.getByRole('link', { name: /forgot/i });
  }

  getSignUpLink() {
    return this.page.getByRole('link', { name: /sign up/i });
  }

  getSignInButton() {
    return this.page.getByRole('button', { name: /sign in with email/i });
  }

  getSuccessCheckIcon() {
    return this.page.getByTestId('reset-link-sent');
  }
}
