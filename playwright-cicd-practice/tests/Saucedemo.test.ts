import { test, expect } from '@playwright/test';

test('SauceDemo Login Test', async ({ page }) => {
  await page.goto('https://www.saucedemo.com/');
  await page.locator('[data-test="username"]').fill('standard_user');
  await page.locator('[data-test="password"]').fill('secret_sauce');
  await page.locator('[data-test="login-button"]').click();
  await expect(page.locator('.title')).toHaveText('Products');
});

//console.log('Simulating a developer code change'1); 
//console.log('Simulating a developer code change'1); 