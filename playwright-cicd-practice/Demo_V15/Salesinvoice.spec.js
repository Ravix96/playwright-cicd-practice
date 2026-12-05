// create-quotation.js
// Setup: npm init -y && npm i playwright && npx playwright install chromium
// Run:   node create-quotation.js

const { chromium } = require('playwright');
const { randomInt } = require('node:crypto');

function getTomorrowERPDate() {
  const date = new Date();
  date.setDate(date.getDate() + 1);

  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}-${month}-${date.getFullYear()}`;
}

const CONFIG = {
  baseUrl: 'https://erp15demo.tridotstech.com',
  username: process.env.ERP_USERNAME || 'mohamedfarook@tridotstech.com',
  password: process.env.ERP_PASSWORD || 'Test@123',
  quotation: {
    company: 'Tridots - Mohamed Farook',
    customer: 'Farook Clone',
    items: [
      {
        itemCode: 'i17', // matches "i17: iphone 17 pro"
        qty: '1',
        rate: '88000',
      },
    ],
    submitAfterSave: true,
  },
  salesOrder: {
    deliveryDate: getTomorrowERPDate(),
    sourceWarehouse: 'Stores - T-MF',
    existingName: process.env.ERP_SALES_ORDER || '',
  },
  paymentEntry: {
    salesInvoiceName: process.env.ERP_SALES_INVOICE || '',
    modeOfPayment: 'Cash',
  },
};

async function selectLinkField(page, form, fieldname, value) {
  const input = form.locator(`[data-fieldname="${fieldname}"] input`).first();
  await input.click();
  await input.fill('');
  await input.pressSequentially(value, { delay: 50 });

  const option = page
    .locator('[role="listbox"]:visible [role="option"]')
    .filter({ hasText: value })
    .first();
  await option.waitFor({ state: 'visible', timeout: 10000 });
  await option.click();
}

async function fillItemRow(page, form, rowIdx, item) {
  const itemsTable = form.locator('.frappe-control[data-fieldname="items"]');
  const row = itemsTable.locator(`.grid-row[data-idx="${rowIdx}"]`);

  if ((await row.count()) === 0) {
    await itemsTable.locator('button.grid-add-row').click();
    await row.waitFor({ state: 'visible' });
  }

  const rowName = await row.getAttribute('data-name');
  if (!rowName) {
    throw new Error(`Could not identify the quotation item row for ${item.itemCode}.`);
  }
  const itemRow = itemsTable.locator(`.grid-row[data-name="${rowName}"]`);

  // 1. Item Code
  await itemRow.locator('.col[data-fieldname="item_code"]').first().click();
  const itemInput = itemRow.locator('.col[data-fieldname="item_code"] input');
  await itemInput.waitFor({ state: 'visible' });
  await itemInput.fill('');
  await itemInput.pressSequentially(item.itemCode, { delay: 50 });

  const itemOption = itemRow
    .locator('.awesomplete [role="option"]:visible')
    .filter({ hasText: item.itemCode })
    .first();
  await itemOption.waitFor({ state: 'visible', timeout: 10000 });
  await itemOption.click();
  await page.waitForFunction(
    ({ name, itemCode }) => {
      const itemRow = window.frappe?.model?.get_doc('Quotation Item', name);
      return (
        itemRow?.item_code === itemCode &&
        Boolean(itemRow?.item_name?.trim() && itemRow?.uom?.trim())
      );
    },
    { name: rowName, itemCode: item.itemCode },
    { timeout: 10000 }
  );

  // 2. Quantity
  await itemRow.locator('.col[data-fieldname="qty"]').first().click();
  const qtyInput = itemRow.locator('.col[data-fieldname="qty"] input');
  await qtyInput.waitFor({ state: 'visible' });
  await qtyInput.fill(String(item.qty));
  await qtyInput.blur();

  // 3. Rate (INR)
  if (item.rate !== null && item.rate !== undefined) {
    await itemRow.locator('.col[data-fieldname="rate"]').first().click();
    const rateInput = itemRow.locator('.col[data-fieldname="rate"] input');
    await rateInput.waitFor({ state: 'visible' });
    await rateInput.fill(String(item.rate));
    await rateInput.blur();
  }

  return rowName;
}

async function keepConfiguredItemRows(page, configuredRowNames) {
  while (true) {
    const extraRowName = await page.evaluate((rowNames) => {
      const rows = window.cur_frm?.doc?.items || [];
      return rows.find((row) => !rowNames.includes(row.name))?.name || null;
    }, configuredRowNames);
    if (!extraRowName) break;

    await page.evaluate((name) => {
      const gridRow = window.cur_frm.get_field('items').grid.grid_rows_by_docname[name];
      if (!gridRow || typeof gridRow.remove !== 'function') {
        throw new Error(`Could not remove unexpected quotation item row ${name}.`);
      }
      gridRow.remove();
    }, extraRowName);

    await page.waitForFunction(
      (name) => !(window.cur_frm?.doc?.items || []).some((row) => row.name === name),
      extraRowName,
      { timeout: 10000 }
    );
  }

  await page.waitForFunction(
    (rowNames) => {
      const rows = window.cur_frm?.doc?.items || [];
      return (
        rows.length === rowNames.length &&
        rows.every(
          (row) =>
            rowNames.includes(row.name) &&
            row.item_name?.trim() &&
            row.uom?.trim()
        )
      );
    },
    configuredRowNames,
    { timeout: 10000 }
  );
}

async function createFromDocument(page, form, label, urlPattern) {
  const createBtn = form.locator('button', { hasText: 'Create' }).first();
  await createBtn.waitFor({ state: 'visible', timeout: 15000 });
  await createBtn.click();

  const option = page
    .locator('.dropdown-menu:visible a, [role="menu"]:visible [role="menuitem"], [role="menu"]:visible a')
    .filter({ hasText: label })
    .first();
  await option.waitFor({ state: 'visible', timeout: 10000 });
  await option.click();
  await page.waitForURL(urlPattern, { timeout: 15000 });
}

async function saveAndSubmit(page, form, urlPattern, label) {
  const saveBtn = form.locator('button.primary-action', { hasText: 'Save' });
  await saveBtn.waitFor({ state: 'visible', timeout: 15000 });
  await saveBtn.click();
  await page.waitForURL(urlPattern, { timeout: 20000 });
  console.log(`Saved Draft ${label}:`, page.url());

  const submitBtn = form.locator('button.primary-action', { hasText: 'Submit' });
  await submitBtn.waitFor({ state: 'visible', timeout: 15000 });
  await submitBtn.click();

  const confirmYes = page.locator('.modal-dialog:visible button.btn-primary');
  await confirmYes.waitFor({ state: 'visible', timeout: 10000 });
  await confirmYes.click();
  await submitBtn.waitFor({ state: 'hidden', timeout: 20000 });
  console.log(`Submitted ${label}:`, page.url());
}

async function createCashPaymentEntry(page, invoiceForm) {
  await createFromDocument(
    page,
    invoiceForm,
    'Payment',
    /\/app\/payment-entry\/new-payment-entry-.+/
  );
  const paymentEntryForm = page.locator('.page-container:visible');
  await selectLinkField(
    page,
    paymentEntryForm,
    'mode_of_payment',
    CONFIG.paymentEntry.modeOfPayment
  );
  const modeOfPaymentInput = paymentEntryForm.locator(
    '.frappe-control[data-fieldname="mode_of_payment"] input'
  );
  const selectedModeOfPayment = (await modeOfPaymentInput.inputValue()).trim();
  if (!selectedModeOfPayment.toLowerCase().startsWith('cash')) {
    throw new Error(
      `Mode of Payment was not set to Cash; current input value: ${JSON.stringify(selectedModeOfPayment)}`
    );
  }

  const chequeNumber = String(randomInt(1000000000, 10000000000));
  const referenceInput = paymentEntryForm.locator(
    '.frappe-control[data-fieldname="cheque_no"] input, .frappe-control[data-fieldname="reference_no"] input'
  );
  const visibleReferenceInput = referenceInput.filter({ visible: true }).first();
  await visibleReferenceInput.waitFor({ state: 'visible', timeout: 10000 });
  await visibleReferenceInput.fill(chequeNumber);
  console.log('Payment cheque/reference number:', chequeNumber);

  await saveAndSubmit(
    page,
    paymentEntryForm,
    /\/app\/payment-entry\/(?!new-payment-entry-).+/,
    'Payment Entry'
  );
}

(async () => {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  try {
    // 1. Login
    await page.goto(`${CONFIG.baseUrl}/login`, { waitUntil: 'domcontentloaded' });
    await page.locator('#login_email').fill(CONFIG.username);
    await page.locator('#login_password').fill(CONFIG.password);
    await page.locator('button.btn-login').click();
    await page.waitForURL('**/app/**', { timeout: 20000 });

    if (process.env.ERP_CHECK_PAYMENT_FOR) {
      await page.waitForFunction(() => Boolean(window.frappe && window.frappe.call));
      const paymentCheck = await page.evaluate(async (invoiceName) => {
        const invoiceResponse = await frappe.call({
          method: 'frappe.client.get',
          args: { doctype: 'Sales Invoice', name: invoiceName },
        });
        const entriesResponse = await frappe.call({
          method: 'frappe.client.get_list',
          args: {
            doctype: 'Payment Entry',
            fields: ['name', 'docstatus', 'mode_of_payment', 'creation'],
            order_by: 'creation desc',
            limit_page_length: 30,
          },
        });
        const matches = [];
        for (const entry of entriesResponse.message || []) {
          const response = await frappe.call({
            method: 'frappe.client.get',
            args: { doctype: 'Payment Entry', name: entry.name },
          });
          const references = (response.message?.references || []).filter(
            (reference) => reference.reference_name === invoiceName
          );
          if (references.length) {
            matches.push({
              name: entry.name,
              docstatus: entry.docstatus,
              mode_of_payment: entry.mode_of_payment,
              references,
            });
          }
        }
        const invoice = invoiceResponse.message || {};
        return {
          invoice: {
            name: invoice.name,
            docstatus: invoice.docstatus,
            status: invoice.status,
            outstanding_amount: invoice.outstanding_amount,
          },
          paymentEntries: matches,
        };
      }, process.env.ERP_CHECK_PAYMENT_FOR);
      console.log('Payment diagnostic:', JSON.stringify(paymentCheck, null, 2));
      return;
    }

    if (CONFIG.paymentEntry.salesInvoiceName) {
      await page.goto(
        `${CONFIG.baseUrl}/app/sales-invoice/${encodeURIComponent(
          CONFIG.paymentEntry.salesInvoiceName
        )}`,
        { waitUntil: 'domcontentloaded' }
      );
      await page.waitForURL(/\/app\/sales-invoice\/(?!new-sales-invoice-).+/, {
        timeout: 15000,
      });

      const invoiceStatus = page.locator('.page-container:visible .indicator-pill:visible').first();
      await invoiceStatus.waitFor({ state: 'visible', timeout: 15000 });
      const invoiceStatusText = (await invoiceStatus.innerText()).trim();
      if (!invoiceStatusText || invoiceStatusText === 'Draft') {
        throw new Error(
          `Sales Invoice must be submitted before payment; status: ${invoiceStatusText || 'unknown'}`
        );
      }

      const invoiceForm = page.locator('.page-container:visible');
      await createCashPaymentEntry(page, invoiceForm);
    } else {
    if (CONFIG.salesOrder.existingName) {
      await page.goto(
        `${CONFIG.baseUrl}/app/sales-order/${encodeURIComponent(CONFIG.salesOrder.existingName)}`,
        { waitUntil: 'domcontentloaded' }
      );
      await page.waitForURL(/\/app\/sales-order\/(?!new-sales-order-).+/, { timeout: 15000 });
      const orderStatus = page.locator('.page-container:visible .indicator-pill:visible').first();
      await orderStatus.waitFor({ state: 'visible', timeout: 15000 });
      const orderStatusText = (await orderStatus.innerText()).trim();
      if (!orderStatusText || orderStatusText === 'Draft') {
        throw new Error(`Sales Order must be submitted before conversion; status: ${orderStatusText || 'unknown'}`);
      }
      console.log('Existing Sales Order status:', orderStatusText);
    } else {
      // 2. Go to Quotation List & click "Add Quotation"
      await page.goto(`${CONFIG.baseUrl}/app/quotation`, { waitUntil: 'domcontentloaded' });
      const addBtn = page.locator(
        '.page-container:visible button.primary-action:has([data-label="Add%20Quotation"])'
      );
      await addBtn.waitFor({ state: 'visible', timeout: 15000 });
      await addBtn.click();
      await page.waitForURL('**/app/quotation/new-quotation-*', { timeout: 15000 });

      const form = page.locator('.page-container:visible');
      await form.locator('[data-fieldname="company"] input').waitFor({ state: 'visible' });

      // 3. Fill Company & Customer
      await selectLinkField(page, form, 'company', CONFIG.quotation.company);
      await selectLinkField(page, form, 'party_name', CONFIG.quotation.customer);
      await page.waitForLoadState('networkidle');

      // 4. Fill Items table
      const configuredItemRowNames = [];
      for (let i = 0; i < CONFIG.quotation.items.length; i++) {
        configuredItemRowNames.push(
          await fillItemRow(page, form, i + 1, CONFIG.quotation.items[i])
        );
      }
      await keepConfiguredItemRows(page, configuredItemRowNames);

      // 5. Click Save
      const saveBtn = form.locator('button.primary-action', { hasText: 'Save' });
      await saveBtn.click();
      await page.waitForURL(/\/app\/quotation\/(?!new-quotation-).+/, { timeout: 20000 });
      console.log('Saved Draft Quotation:', page.url());

      // 6. Click Submit & Confirm "Yes"
      if (CONFIG.quotation.submitAfterSave) {
        const submitBtn = form.locator('button.primary-action', { hasText: 'Submit' });
        await submitBtn.waitFor({ state: 'visible', timeout: 15000 });
        await submitBtn.click();

        const confirmYes = page.locator('.modal-dialog:visible button.btn-primary');
        await confirmYes.waitFor({ state: 'visible', timeout: 10000 });
        await confirmYes.click();

        // Wait for status indicator to become "Open"
        await form.locator('.indicator-pill:has-text("Open")').waitFor({
          state: 'visible',
          timeout: 15000,
        });
        console.log('Submitted Quotation (Open):', page.url());

        // 7. Create Sales Order from the submitted Quotation
        const createBtn = form.locator('button', { hasText: 'Create' }).first();
        await createBtn.waitFor({ state: 'visible', timeout: 15000 });
        await createBtn.click();

        const salesOrderOption = page
          .locator('.dropdown-menu:visible a, [role="menu"]:visible [role="menuitem"], [role="menu"]:visible a')
          .filter({ hasText: 'Sales Order' })
          .first();
        await salesOrderOption.waitFor({ state: 'visible', timeout: 10000 });
        await salesOrderOption.click();
        await page.waitForURL(/\/app\/sales-order\/new-sales-order-.+/, { timeout: 15000 });

        const salesOrderForm = page.locator('.page-container:visible');
        // 8. Set Delivery Date
        const deliveryDateInput = salesOrderForm.locator(
          '.frappe-control[data-fieldname="delivery_date"] input:visible'
        );
        await deliveryDateInput.waitFor({ state: 'visible', timeout: 15000 });
        await deliveryDateInput.fill(CONFIG.salesOrder.deliveryDate);
        await deliveryDateInput.press('Tab');
        const enteredDeliveryDate = await deliveryDateInput.inputValue();
        if (!enteredDeliveryDate.trim()) {
          throw new Error('Delivery Date remained empty after entry.');
        }

        // 9. Set Source Warehouse
        await selectLinkField(
          page,
          salesOrderForm,
          'set_warehouse',
          CONFIG.salesOrder.sourceWarehouse
        );

        // 10. Save the Sales Order
        const salesOrderSaveBtn = salesOrderForm.locator('button.primary-action', {
          hasText: 'Save',
        });
        await salesOrderSaveBtn.waitFor({ state: 'visible', timeout: 15000 });
        await salesOrderSaveBtn.click();
        await page.waitForURL(/\/app\/sales-order\/(?!new-sales-order-).+/, {
          timeout: 20000,
        });
        console.log('Saved Draft Sales Order:', page.url());

        // 11. Submit the Sales Order
        const salesOrderSubmitBtn = salesOrderForm.locator('button.primary-action', {
          hasText: 'Submit',
        });
        await salesOrderSubmitBtn.waitFor({ state: 'visible', timeout: 15000 });
        await salesOrderSubmitBtn.click();

        const salesOrderConfirmYes = page.locator('.modal-dialog:visible button.btn-primary');
        await salesOrderConfirmYes.waitFor({ state: 'visible', timeout: 10000 });
        await salesOrderConfirmYes.click();

        await salesOrderForm.locator('.indicator-pill:has-text("To Deliver and Bill")').waitFor({
          state: 'visible',
          timeout: 15000,
        });
        console.log('Submitted Sales Order:', page.url());
      } else {
        throw new Error('Sales Order creation requires quotation.submitAfterSave to be enabled.');
      }
    }

    const sourceForm = page.locator('.page-container:visible');

    // 12. Create and submit a Delivery Note from the Sales Order
    await createFromDocument(
      page,
      sourceForm,
      'Delivery Note',
      /\/app\/delivery-note\/new-delivery-note-.+/
    );
    const deliveryNoteForm = page.locator('.page-container:visible');
    await saveAndSubmit(
      page,
      deliveryNoteForm,
      /\/app\/delivery-note\/(?!new-delivery-note-).+/,
      'Delivery Note'
    );

    // 13. Create and submit a Sales Invoice from the Delivery Note
    await createFromDocument(
      page,
      deliveryNoteForm,
      'Sales Invoice',
      /\/app\/sales-invoice\/new-sales-invoice-.+/
    );
    const salesInvoiceForm = page.locator('.page-container:visible');
    await saveAndSubmit(
      page,
      salesInvoiceForm,
      /\/app\/sales-invoice\/(?!new-sales-invoice-).+/,
      'Sales Invoice'
    );
    await createCashPaymentEntry(page, salesInvoiceForm);
    }
  } finally {
    await browser.close();
  }
})();