type AndroidBridge = {
  checkForUpdates(): void;
  syncNotifications(login: string, token: string, weighTime: string, weighedToday: string): void;
  refreshFriendNotifications(): void;
  allowNotifications(): void;
  saveDocument(id: string, name: string, mime: string, base64: string): void;
};

export const isAndroidApp = import.meta.env.MODE === 'android';
export const android = isAndroidApp
  ? (window as Window & { EatAndroid?: AndroidBridge }).EatAndroid
  : undefined;

export async function copyText(text: string) {
  if (!android) await navigator.clipboard.writeText(text);
}

export async function saveAndroidDocument(
  bridge: AndroidBridge,
  name: string,
  mime: string,
  blob: Blob,
): Promise<boolean> {
  const encoded = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const onResult = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string; result: string }>).detail;
      if (detail.id !== id) return;
      window.removeEventListener('eat-document-result', onResult);
      if (detail.result === 'error') reject(new Error('Не удалось сохранить файл.'));
      else resolve(detail.result === 'saved');
    };
    window.addEventListener('eat-document-result', onResult);
    bridge.saveDocument(id, name, mime, encoded);
  });
}
