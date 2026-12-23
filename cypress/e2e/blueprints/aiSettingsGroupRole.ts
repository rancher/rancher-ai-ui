const namespace = 'cattle-ai-agent-system';

/**
 * Group every Rancher user belongs to, used to grant permissions through a group binding only.
 */
export const AUTHENTICATED_GROUP = 'system:cattle:authenticated';

/**
 * Role allowing to view and save the AI Assistant settings in the AI agent namespace.
 */
export const aiSettingsRole = {
  type:     'rbac.authorization.k8s.io.role',
  metadata: {
    name: 'e2e-ai-settings-editor',
    namespace
  },
  rules: [
    {
      apiGroups: [''],
      resources: ['configmaps', 'secrets'],
      verbs:     ['get', 'list', 'watch', 'update', 'patch']
    },
    {
      apiGroups: ['apps'],
      resources: ['deployments'],
      verbs:     ['get', 'list', 'watch', 'update', 'patch']
    },
    {
      apiGroups: ['ai.cattle.io'],
      resources: ['aiagentconfigs'],
      verbs:     ['get', 'list', 'watch']
    },
    {
      // The page reads the settings and the models of the providers from the AI agent, as the liz-user role allows
      apiGroups:     [''],
      resources:     ['services/proxy'],
      resourceNames: ['http:rancher-ai-agent:80'],
      verbs:         ['get']
    },
  ]
};

/**
 * Binds the AI settings role to the group of all authenticated users, not to a user.
 */
export const aiSettingsGroupRoleBinding = {
  type:     'rbac.authorization.k8s.io.rolebinding',
  metadata: {
    name: 'e2e-ai-settings-editor-authenticated',
    namespace
  },
  roleRef: {
    apiGroup: 'rbac.authorization.k8s.io',
    kind:     'Role',
    name:     aiSettingsRole.metadata.name
  },
  subjects: [{
    apiGroup: 'rbac.authorization.k8s.io',
    kind:     'Group',
    name:     AUTHENTICATED_GROUP
  }]
};
