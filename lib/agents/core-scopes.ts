export const scopeLabels = {
  'workspaces:read':'查看工作区', 'workspaces:write':'编辑工作区', 'workspaces:members':'管理成员', 'workspaces:delete':'删除工作区内容', 'workspaces:approve':'审批', 'workspaces:package':'交付打包',
  'community:read':'浏览社区', 'community:write':'社区写入与拟稿', 'community:publish':'免确认直接公开发布',
  'ideas:read':'查看想法', 'ideas:write':'编辑想法', 'projects:read':'查看项目', 'projects:write':'编辑项目',
  'todos:read':'查看待办', 'todos:write':'编辑待办', 'events:read':'读取订阅与事件', 'events:write':'管理事件订阅',
};
export const AGENT_SCOPES = Object.keys(scopeLabels) as (keyof typeof scopeLabels)[];
