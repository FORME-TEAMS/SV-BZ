(function(){
  function renderUserRow(user, context) {
    const { ROLE_LABELS, roleOptions, cityOptionsHtml, formatCityScope, renderCityScopeChips, permissionCheckboxes, permissionBulkActions, escapeHtml } = context;
    return `
      <tr data-user-id="${user.id}" data-current-role="${user.role}" data-current-active="${user.isActive ? '1' : '0'}">
        <td><b>${escapeHtml(user.login)}</b><br><span class="role-pill">${ROLE_LABELS[user.role] || user.role}</span></td>
        <td><select data-role>${roleOptions(user.role)}</select></td>
        <td><select data-city-scope multiple size="3" aria-label="Франшизы пользователя">${cityOptionsHtml(user.cityScope || [])}</select><div class="settings-city-chips" aria-label="Активный cityScope">${renderCityScopeChips(user.cityScope, user.role)}</div><span class="settings-subtitle">${escapeHtml(formatCityScope(user.cityScope, user.role))}</span></td>
        <td>${permissionCheckboxes(user.permissions || {})}${permissionBulkActions()}</td>
        <td><select data-active><option value="1" ${user.isActive ? 'selected' : ''}>Активен</option><option value="0" ${!user.isActive ? 'selected' : ''}>Отключен</option></select></td>
        <td><input data-password type="password" placeholder="Оставить прежний" autocomplete="new-password"></td>
        <td><button class="settings-btn secondary" type="button" data-save>Сохранить</button></td>
      </tr>`;
  }

  window.AppSettingsUsersRenderer = { renderUserRow };
})();

