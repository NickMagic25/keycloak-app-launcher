export function applyBranding(document, branding) {
  document.title = branding.name;
  document.getElementById('brand-name').textContent = branding.name;
  document.getElementById('brand-link').setAttribute('aria-label', `${branding.name} home`);
  document.getElementById('workspace-description').textContent = branding.subtitle;
  document.getElementById('page-description').setAttribute('content', branding.subtitle);
  document.getElementById('footer-brand').textContent = branding.name;
  const footer = document.getElementById('footer-message');
  footer.textContent = branding.footer;
  footer.hidden = !branding.footer;
}
