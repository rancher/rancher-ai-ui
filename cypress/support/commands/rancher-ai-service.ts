import { InstallRancherAIServiceArgs } from '@/cypress/globals';
import { rancherApiUrl } from '../utils/rancher-url';
import { ExecResult } from '@rancher/cypress/globals';

/**
 * Resolves a kubeconfig for the local cluster and yields its path.
 *
 * In the Helm-on-k3s CI topology a direct kubeconfig for the cluster is already on disk
 * (written by install-rancher-helm.sh, path passed via the `kubeconfig` Cypress expose value). We use it
 * directly because (a) Rancher's `generateKubeconfig` action returns a proxied kubeconfig
 * whose `config` is empty here, and (b) helm release metadata is only visible from the same
 * (direct) kubeconfig the charts were installed with, so `helm uninstall` actually tears the
 * agent down - which the disconnection tests depend on. Falls back to `generateKubeconfig`
 * for environments that don't provide a direct kubeconfig.
 */
function resolveKubeconfig(): Cypress.Chainable<string> {
  const directKubeconfig = Cypress.expose('kubeconfig');

  if (directKubeconfig) {
    return cy.wrap<string>(directKubeconfig, { log: false });
  }

  return cy.getCookie('CSRF').then((token) => {
    return cy.request({
      method:  'POST',
      url:     rancherApiUrl('/v3/clusters/local?action=generateKubeconfig'),
      headers: {
        'x-api-csrf': token?.value,
        Accept:       'application/json'
      },
    }).then((resp) => {
      expect(resp.status).to.eq(200);

      const kubeconfig = `${ Cypress.config('downloadsFolder') }/local.yaml`;

      // cy.writeFile only enqueues the write, so the path has to be yielded from its chain -
      // returning it directly would mix async and sync code and fail the command.
      return cy.writeFile(kubeconfig, resp.body.config).then(() => kubeconfig);
    });
  });
}

/**
 * Installs Rancher AI to the local cluster.
 */
Cypress.Commands.add('installRancherAIService', ( args: InstallRancherAIServiceArgs = { waitForAIServiceReady: true }) => {
  return resolveKubeconfig().then((kubeconfig) => {
    const waitFlag = args.waitForAIServiceReady ? 'true' : 'false';
    const fetchReposFlag = 'false';

    const cmd = `.github/scripts/deploy-rancher-ai.sh ${ kubeconfig } ${ waitFlag } ${ fetchReposFlag }`;

    cy.log('Cmd to execute:', cmd, 'flags: waitForAIServiceReady =', waitFlag, ', fetchRepos =', fetchReposFlag);

    cy.task<ExecResult>('execCommand', cmd, { timeout: 240000 }).then((result) => {
      if (args.waitForAIServiceReady) {
        cy.log(`Script output: ${ result.stdout || 'None' }`);
        cy.log(`Script error: ${ result.stderr || 'None' }`);

        expect(result.exitCode).to.eq(0);
      }
    });
  });
});

/**
 * Uninstalls Rancher AI from the local cluster.
 */
Cypress.Commands.add('uninstallRancherAIService', () => {
  return resolveKubeconfig().then((kubeconfig) => {
    const cmd = `.github/scripts/uninstall-rancher-ai.sh ${ kubeconfig }`;

    cy.task<ExecResult>('execCommand', cmd, { timeout: 240000 }).then((result) => {
      cy.log(`Script output: ${ result.stdout || 'None' }`);
      cy.log(`Script error: ${ result.stderr || 'None' }`);

      expect(result.exitCode).to.eq(0);
    });

    // Wait some time for the uninstalled schemas to be removed from Rancher
    cy.wait(2000);
  });
});

/**
 * Redeploys the rancher-ai-agent deployment (rollout restart), keeping the Helm release installed.
 */
Cypress.Commands.add('redeployRancherAIAgent', (args: { waitForAIServiceReady?: boolean } = { waitForAIServiceReady: true }) => {
  return resolveKubeconfig().then((kubeconfig) => {
    const deployment = `deployment/rancher-ai-agent -n cattle-ai-agent-system --kubeconfig=${ kubeconfig }`;

    cy.task<ExecResult>('execCommand', `kubectl rollout restart ${ deployment }`, { timeout: 30000 }).then((result) => expect(result.exitCode, result.stderr).to.eq(0));

    if (args.waitForAIServiceReady) {
      cy.task<ExecResult>('execCommand', `kubectl rollout status ${ deployment } --timeout=300s`, { timeout: 330000 }).then((result) => expect(result.exitCode, result.stderr).to.eq(0));
    }
  });
});

/**
 * Deletes the rancher-ai-agent deployment, keeping the Helm release: the chat shows the "pod not found" error
 * instead of the install panel. Use `restoreRancherAIAgentDeployment` to deploy it again.
 */
Cypress.Commands.add('deleteRancherAIAgentDeployment', () => {
  return resolveKubeconfig().then((kubeconfig) => {
    cy.task<ExecResult>('execCommand', `kubectl delete deployment/rancher-ai-agent -n cattle-ai-agent-system --ignore-not-found --wait=false --kubeconfig=${ kubeconfig }`, { timeout: 30000 }).then((result) => expect(result.exitCode, result.stderr).to.eq(0));
  });
});

/**
 * Deploys again the rancher-ai-agent deployment from the installed Helm release.
 */
Cypress.Commands.add('restoreRancherAIAgentDeployment', (args: InstallRancherAIServiceArgs = { waitForAIServiceReady: true }) => {
  return resolveKubeconfig().then((kubeconfig) => {
    // Helm creates the release resources missing from the cluster
    cy.task<ExecResult>('execCommand', `helm upgrade ai-agent ./rancher-ai-agent/chart/agent -n cattle-ai-agent-system --reuse-values --kubeconfig=${ kubeconfig }`, { timeout: 120000 }).then((result) => expect(result.exitCode, result.stderr).to.eq(0));

    if (args.waitForAIServiceReady) {
      cy.task<ExecResult>('execCommand', `kubectl rollout status deployment/rancher-ai-agent -n cattle-ai-agent-system --timeout=300s --kubeconfig=${ kubeconfig }`, { timeout: 330000 }).then((result) => expect(result.exitCode, result.stderr).to.eq(0));
    }
  });
});

/**
 * Updates the AI Assistant configurations by modifying the relevant ConfigMap and Secret, then restarts the Ai Agent deployment.
 *
 * @param data - A record of key-value pairs to update in the ConfigMap and Secret.
 * @returns A promise that resolves once the configurations have been updated and the deployment restarted.
 * @example
 * cy.updateAiAssistantConfigs({ PLAN_ENABLED: 'true' });
 */
Cypress.Commands.add('updateAiAssistantConfigs', (data: Record<string, string>) => {
  const namespace = 'cattle-ai-agent-system';
  const configMapName = 'llm-config';
  const secretName = 'llm-secret';

  cy.getRancherResource('v1', 'configmaps', `${ namespace }/${ configMapName }`).then((configMapResp) => {
    const configMap = configMapResp.body;
    const configMapData = configMap.data || {};

    // Merge data for configmap
    Object.entries(data).forEach(([key, value]) => {
      if (configMapData[key] !== undefined) {
        configMapData[key] = value;
      }
    });

    const updatedConfigMap = {
      metadata: { ...configMap.metadata },
      data:     configMapData
    };

    return cy.getRancherResource('v1', 'secrets', `${ namespace }/${ secretName }`).then((secretResp) => {
      const secret = secretResp.body;
      const secretData = secret.data || {};

      cy.log(`Fetched Secret: ${ JSON.stringify(secretData) }`);

      // Merge data for secret
      Object.entries(data).forEach(([key, value]) => {
        if (secretData[key] !== undefined) {
          secretData[key] = btoa(value);
        }
      });

      const updatedSecret = {
        metadata: { ...secret.metadata },
        data:     secretData
      };

      // Update Settings
      cy.setRancherResource('v1', 'configmaps', `${ namespace }/${ configMapName }`, updatedConfigMap);
      cy.setRancherResource('v1', 'secrets', `${ namespace }/${ secretName }`, updatedSecret);

      cy.log('Updated ConfigMap and Secret');

      return resolveKubeconfig().then((kubeconfig) => {
        cy.log('Restarting rancher-ai-agent deployment...');

        const restartCmd = `kubectl rollout restart deployment/rancher-ai-agent -n cattle-ai-agent-system --kubeconfig=${ kubeconfig }`;

        cy.task<ExecResult>('execCommand', restartCmd, { timeout: 30000 }).then((result) => {
          expect(result.exitCode, result.stderr).to.eq(0);
          cy.log(`Deployment rollout initiated: ${ result.stdout }`);
        });

        // Wait for rollout to complete (timeout 300s)
        const waitCmd = `kubectl rollout status deployment/rancher-ai-agent -n cattle-ai-agent-system --timeout=300s --kubeconfig=${ kubeconfig }`;

        cy.log('Waiting for pod to be active...');
        cy.task<ExecResult>('execCommand', waitCmd, { timeout: 330000 }).then((result) => {
          expect(result.exitCode, result.stderr).to.eq(0);
          cy.log(`Pod is ready: ${ result.stdout }`);
        });

        // Wait a bit more to ensure the pod is fully ready
        cy.wait(2000);
      });
    });
  });
});

/**
 * Waits for the AI agent REST API to answer again, e.g. after saving settings restarts the agent.
 * Loading the settings page while it is down sends the browser to Rancher's "Network Error" page.
 */
Cypress.Commands.add('waitForAIAgentAPI', () => {
  // The agent authenticates its API with the user's session cookie, so poll it with `cy.request` (which sends
  // the browser cookies) instead of `kubectl get --raw` (the service proxy can't forward the cookie: always 401)
  const url = rancherApiUrl(`${ Cypress.expose('chatServiceProxyPath') }/settings`);
  const deadline = Date.now() + 120000;

  const poll = (): Cypress.Chainable<any> => cy.request({
    url,
    failOnStatusCode: false,
    log:              false
  }).then((resp) => {
    if (resp.status === 200) {
      return;
    }

    expect(Date.now() < deadline, `AI agent API ready (last status ${ resp.status })`).to.equal(true);

    return cy.wait(2000, { log: false }).then(poll);
  });

  return poll();
});
