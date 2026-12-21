// React resets forms after a Server Action, even when it returns a validation error.
// During that commit React events are paused, so listen on the form itself.
export function preserveFormValues(form: HTMLFormElement | null) {
  if (!form) return;
  const preventReset = (event: Event) => event.preventDefault();
  form.addEventListener("reset", preventReset);
  return () => form.removeEventListener("reset", preventReset);
}
