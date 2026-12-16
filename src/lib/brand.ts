export const BRAND = {
  name: "Tech Trends",
  address: ["9 Bunmitola Adeboye St,", "Oke-Afa, Isolo"],
  phone: "+2348033871450",
  logoPath: "/brand/logo-full.png",
  logoWhitePath: "/brand/logo-full-white.png",
  // Logo pixel size is 1284 x 359; keep the ratio when scaling.
  logoRatio: 1284 / 359,
  ink: "#222021",
} as const;

let logoCache: Promise<string | null> | null = null;

/** Browser only: loads the logo as a data URL so jsPDF can embed it. */
export function loadLogoDataUrl(): Promise<string | null> {
  if (!logoCache) {
    logoCache = fetch(BRAND.logoPath)
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error("logo"))))
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          })
      )
      .catch(() => null);
  }
  return logoCache;
}
