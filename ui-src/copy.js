// The frame has no clipboard permission: the selection of a hidden field is copied instead.
export function copyText(value) {
  const field = Object.assign(document.createElement("textarea"), { value, readOnly: true });
  field.style.cssText = "position:fixed;top:0;opacity:0";
  const focused = document.activeElement;
  document.body.append(field);
  field.select();
  const done = document.execCommand("copy");
  field.remove();
  focused?.focus();
  return done;
}
