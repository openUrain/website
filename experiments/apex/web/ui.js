// A text control can match :focus-visible even after a click. Typing keeps the current mode.
document.addEventListener('pointerdown', () => {
  document.documentElement.setAttribute('data-pointer-focus', '');
}, true);
document.addEventListener('keydown', event => {
  if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    document.documentElement.removeAttribute('data-pointer-focus');
  }
}, true);

for (const button of document.querySelectorAll('[data-dialog]')) {
  const dialog = document.getElementById(button.dataset.dialog);
  button.addEventListener('click', () => dialog.showModal());
  for(const close of dialog.querySelectorAll('[data-close]')) close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.querySelector('form').reset());
}
const input = document.querySelector('#photo-file');
if (input) {
  const preview = document.querySelector('#preview');
  const original = preview.previousElementSibling;
  function clearPreview() {
    if (preview.hasAttribute('src')) URL.revokeObjectURL(preview.src);
    preview.removeAttribute('src');
    preview.hidden = true;
    original.hidden = false;
    input.setCustomValidity('');
  }
  input.form.addEventListener('reset',clearPreview);
  input.addEventListener('change', () => {
    clearPreview();
    const file=input.files[0];
    if (!file) return;
    if (!['image/jpeg','image/png'].includes(file.type) || file.size>2*1024*1024) {
      input.setCustomValidity('请选择 2 MB 以内的 PNG 或 JPEG 图片。');
      input.reportValidity();
      return;
    }
    preview.src=URL.createObjectURL(file);
    preview.hidden=false;
    original.hidden=true;
  });
}
window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});
