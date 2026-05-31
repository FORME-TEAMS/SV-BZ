(function(){
  const GROUPS = [
    { key: 'ops', label: 'Операционные', items: ['slots', 'nrp', 'heatmap'] },
    { key: 'finance', label: 'Финансы', items: ['salary', 'compensations', 'consumables'] },
    { key: 'security', label: 'Безопасность', items: ['csvExport', 'deleteRecords'] }
  ];

  function renderPermissionCheckboxes(permissions, labels, userPermissions = {}) {
    const grouped = GROUPS.map((group) => {
      const groupItems = group.items.filter((permission) => permissions.includes(permission));
      if (!groupItems.length) return '';
      return `<div class="permissions-group"><div class="permissions-group-title">${group.label}</div>${groupItems.map((permission) =>
        `<label><input type="checkbox" data-permission="${permission}" ${userPermissions[permission] ? 'checked' : ''}>${labels[permission] || permission}</label>`).join('')}</div>`;
    }).join('');

    const ungrouped = permissions.filter((p) => !GROUPS.some((g) => g.items.includes(p)));
    const extra = ungrouped.map((permission) => `<label><input type="checkbox" data-permission="${permission}" ${userPermissions[permission] ? 'checked' : ''}>${labels[permission] || permission}</label>`).join('');
    return `<div class="permissions-grid">${grouped}${extra}</div>`;
  }

  window.AppSettingsPermissions = {
    groups: GROUPS,
    renderPermissionCheckboxes,
  };
})();
