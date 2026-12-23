import { LoginPagePo } from '@rancher/cypress/e2e/po/pages/login-page.po';
import { rancherApiUrl } from '../utils/rancher-url';

/**
 * Redefines the default login command to use the Rancher login page for POST request payload compatibility,
 * tolerating Rancher version differences in the login request.
 *
 * @param username The user to log in (default: the configured admin)
 * @param password The password of the user (default: the configured password)
 */
Cypress.Commands.add('login', (username: string = Cypress.expose('username'), password?: string) => {
  const loginAs = (password: string) => cy.session(['compat', username, password], () => {
    const loginPage = new LoginPagePo();

    // Matches both Rancher 2.15+ (/v1-public/login) and 2.13/2.14 (/v3-public/localProviders/local?action=login)
    cy.intercept('POST', /\/v[13]-public\/.*login/).as('loginReq');

    LoginPagePo.goTo();
    // Guard against the login page hanging on its loading spinner.
    loginPage.ensureFormReady();
    loginPage.switchToLocal();
    loginPage.submitButton().expectToBeEnabled();
    loginPage.username().set(username);
    loginPage.password().set(password);
    loginPage.submitButton().expectToBeEnabled();
    loginPage.submit();

    cy.wait('@loginReq', { timeout: 120000 })
      .its('response.statusCode')
      .should('be.oneOf', [200, 201]);
    cy.getCookie('R_SESS').should('exist');
    cy.getCookie('CSRF').should('exist');
  });

  if (password === undefined) {
    // The password is a secret: Cypress 16 only yields it asynchronously
    cy.env(['password']).then((env) => loginAs(env.password));
  } else {
    loginAs(password);
  }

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
