import ComponentPo from '@rancher/cypress/e2e/po/components/component.po';
import RancherHeaderPo from '@/cypress/e2e/po/components/rancher-header.po';
import { HeaderPo } from '@/cypress/e2e/po/header.po';
import { ConsolePo } from '@/cypress/e2e/po/console.po';
import ContextPo from '@/cypress/e2e/po/context.po';
import InstallAgentPo from '@/cypress/e2e/po/install-agent.po';
import MessagesPo from '@/cypress/e2e/po/messages.po';

export default class ChatPo extends ComponentPo {
  constructor() {
    super('[data-testid="rancher-ai-ui-chat-container"]');
  }

  processingState(label?: string) {
    if (label) {
      return this.self().get(`[data-testid="rancher-ai-ui-processing-connection-state-${ label.toLowerCase().replace(/\s/g, '-') }"]`);
    }

    return this.self().get('[data-testid^="rancher-ai-ui-processing-connection-state-"]');
  }

  header() {
    return new HeaderPo();
  }

  messagesPanel() {
    return new MessagesPo();
  }

  context() {
    return new ContextPo();
  }

  console() {
    return new ConsolePo();
  }

  installAgent() {
    return new InstallAgentPo();
  }

  isReady(timeout = 10000) {
    return this.self().get('[data-testid="rancher-ai-ui-chat-panel-ready"]', { timeout }).should('exist');
  }

  isNotReady(timeout = 10000) {
    return this.self().get('[data-testid="rancher-ai-ui-chat-panel-not-ready"]', { timeout }).should('exist');
  }

  isOpen(): Cypress.Chainable<boolean> {
    return this.checkExists();
  }

  isClosed(): Cypress.Chainable<boolean> {
    return this.checkNotExists();
  }

  open() {
    RancherHeaderPo.askLizButton().click();
    this.isOpen();
  }

  close() {
    this.header().closeButton().click();
    this.isClosed();
  }

  openHistory() {
    this.header().historyButton().click();
  }

  openViaKeyboard() {
    // v-shortkey disables its document listener when NODE_ENV=test (shortkey.js:208).
    // Trigger the same 'shortkey' CustomEvent that v-shortkey would dispatch,
    // exercising the @shortkey → handleExtensionAction → invoke path.
    RancherHeaderPo.askLizButton().trigger('shortkey');
    this.isOpen();
  }

  closeViaKeyboard() {
    RancherHeaderPo.askLizButton().trigger('shortkey');
    this.isClosed();
  }

  getMessages() {
    return this.messagesPanel().getMessages();
  }

  getMessage(id: string | number) {
    return this.messagesPanel().getMessage(id);
  }

  getErrorMessage(index: number) {
    return this.messagesPanel().getErrorMessage(index);
  }

  getSystemErrorMessage(index: number) {
    return this.messagesPanel().getSystemErrorMessage(index);
  }

  sendMessage(value: string) {
    this.console().sendMessage(value);
  }

  /**
   * Drop everything the chat sends through its open socket: the agent never answers,
   * so the test decides when each message is received with receiveFromAgent.
   */
  muteAgent() {
    cy.window().then((win: any) => {
      cy.stub(win.$globalApp.$store.getters['rancher-ai-ui/connection/ws'], 'send');
    });
  }

  /**
   * Deliver the given data to the chat as if it came from the agent, through the chat's open socket.
   */
  receiveFromAgent(chunks: string[]) {
    cy.window().then(async(win: any) => {
      const ws = win.$globalApp.$store.getters['rancher-ai-ui/connection/ws'];

      for (const data of chunks) {
        await ws.onmessage(new MessageEvent('message', { data }));
      }
    });
  }
}
