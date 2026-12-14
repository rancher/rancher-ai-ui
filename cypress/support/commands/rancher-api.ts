import { LoginPagePo } from '@rancher/cypress/e2e/po/pages/login-page.po';
import { rancherApiUrl } from '../utils/rancher-url';

/**
 * Redefines the default login command to use the Rancher login page for POST request payload compatibility,
 * tolerating Rancher version differences in the login request.
 */
Cypress.Commands.add('login', () => {
  const username = Cypress.expose('username');

  // The password is a secret: Cypress 16 only yields it asynchronously
  cy.env(['password']).then(({ password }) => cy.session(['compat', username, password], () => {
    const loginPage = new LoginPagePo();

    LoginPagePo.goTo();
    // Guard against the login page hanging on its loading spinner.
    loginPage.ensureFormReady();
    loginPage.switchToLocal();
    loginPage.username().set(username);
    loginPage.password().set(password);
    cy.intercept('GET', '/v1/userpreferences*').as('userPreferences');
    loginPage.submit();
    // Success is detected by navigating away from /auth/login, not by asserting on the login
    // request, whose shape varies across the versions under test.
    cy.location('pathname', { timeout: 120000 }).should('not.contain', '/auth/login');
    // Wait for the post-login userpreferences request to finish before cy.session tears down the
    // page to about:blank; otherwise Cypress 16's CDP Fetch interceptor fails on the aborted XHR
    // because @rancher/cypress registers a req.continue() response callback on /v1/userpreferences*.
    cy.wait('@userPreferences', { timeout: 120000 });
  }));

  // The api-request commands rely on a CSRF token that cy.login() normally caches; set it here
  // since this path bypasses cy.login().
  cy.refreshCsrfToken();
});

/**
 * Gets a Rancher resource via the Rancher API
 *
 * Note: this is overriding the default implementation in @rancher/cypress
 * to target the API root (see rancherApiUrl).
 *
 * @param prefix The API prefix (e.g., 'v1')
 * @param resourceType The type of the resource (e.g., 'ai.cattle.io.aiagentconfig')
 * @param resourceId The ID of the resource to get (e.g., 'cattle-ai-agent-system/harvester')
 * @param expectedStatusCode The expected HTTP status code of the response (default: 200)
 * @return The response object from the API call
 */
Cypress.Commands.add('getRancherResource', (prefix, resourceType, resourceId?, expectedStatusCode = 200) => {
  return cy.getCookie('CSRF').then((token) => {
    let path = `/${ prefix }/${ resourceType }`;

    if (resourceId) {
      path += `/${ resourceId }`;
    }

    return cy.request({
      method:  'GET',
      url:     rancherApiUrl(path),
      headers: {
        'x-api-csrf': token?.value,
        Accept:       'application/json'
      },
    }).then((resp) => {
      if (expectedStatusCode) {
        expect(resp.status).to.eq(expectedStatusCode);
      }

      return resp;
    });
  });
});

/**
 * Creates a Rancher resource via the Rancher API.
 *
 * Note: this is overriding the default implementation in @rancher/cypress
 * to remove the dev host from the request URL.
 *
 * @param prefix The API prefix (e.g., 'v1')
 * @param resourceType The type of the resource (e.g., 'ai.cattle.io.aiagentconfig')
 * @param body The JSON stringified body of the resource to create
 * @param failOnStatusCode Whether to fail the test on non-2xx status codes (default: true)
 */
Cypress.Commands.add('createRancherResource', (prefix, resourceType, body, failOnStatusCode = true) => {
  return cy.getCookie('CSRF').then((token) => {
    return cy.request({
      method:  'POST',
      url:     rancherApiUrl(`/${ prefix }/${ resourceType }`),
      headers: {
        'x-api-csrf': token?.value,
        Accept:       'application/json'
      },
      body,
      failOnStatusCode
    }).then((resp) => {
      if (failOnStatusCode) {
        // Expect 200 or 201, Created HTTP status code
        expect(resp.status).to.be.oneOf([200, 201]);
      }
    });
  });
});

/**
 * Updates a Rancher resource via the Rancher API.
 *
 * Note: this is overriding the default implementation in @rancher/cypress
 * to remove the dev host from the request URL.
 *
 * @param prefix The API prefix (e.g., 'v1')
 * @param resourceType The type of the resource (e.g., 'ai.cattle.io.aiagentconfig')
 * @param resourceId The ID of the resource to update (e.g., 'cattle-ai-agent-system/harvester')
 * @param body The JSON stringified body of the resource to update
 */
Cypress.Commands.add('setRancherResource', (prefix, resourceType, resourceId, body) => {
  return cy.getCookie('CSRF').then((token) => {
    return cy.request({
      method:  'PUT',
      url:     rancherApiUrl(`/${ prefix }/${ resourceType }/${ resourceId }`),
      headers: {
        'x-api-csrf': token?.value,
        Accept:       'application/json'
      },
      body
    }).then((resp) => {
      expect(resp.status).to.eq(200);

      return resp;
    });
  });
});

/**
 * Deletes a Rancher resource via the Rancher API.
 *
 * Note: this is overriding the default implementation in @rancher/cypress
 * to remove the dev host from the request URL.
 *
 * @param prefix The API prefix (e.g., 'v1')
 * @param resourceType The type of the resource (e.g., 'ai.cattle.io.aiagentconfig')
 * @param resourceId The ID of the resource to delete (e.g., 'cattle-ai-agent-system/harvester')
 * @param failOnStatusCode Whether to fail the test on non-2xx status codes (default: true)
 */
Cypress.Commands.add('deleteRancherResource', (prefix, resourceType, resourceId, failOnStatusCode = true) => {
  return cy.getCookie('CSRF').then((token) => {
    return cy.request({
      method:  'DELETE',
      url:     rancherApiUrl(`/${ prefix }/${ resourceType }/${ resourceId }`),
      headers: {
        'x-api-csrf': token?.value,
        Accept:       'application/json'
      },
      failOnStatusCode,
    }).then((resp) => {
      if (failOnStatusCode) {
        expect(resp.status).to.be.oneOf([200, 204]);
      }
    });
  });
});
