import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getInstitutionalConfig } from '../lib/institutionalConfig';

describe('Viña Connect — Identidad institucional y páginas públicas legales', () => {
  it('1. Configuración institucional entrega datos reales y lista los aspectos pendientes de aprobación', () => {
    const info = getInstitutionalConfig();
    expect(info.appName).toBe('Viña Connect');
    expect(info.organizationName).toBe('Iglesia Viña Los Ángeles');
    expect(info.cityCountry).toContain('Los Ángeles');
    expect(info.platformStage.toLowerCase()).toContain('pruebas');
    expect(info.pendingApprovalItems.length).toBeGreaterThanOrEqual(4);
  });

  it('2. /privacidad, /terminos y / son rutas públicas fuera de ProtectedRoute conservando retorno OAuth', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const protectedStart = appSrc.indexOf('<Route element={<ProtectedRoute />}>');
    expect(protectedStart).toBeGreaterThan(0);

    const publicSection = appSrc.slice(0, protectedStart);
    expect(publicSection).toContain('path="/privacidad"');
    expect(publicSection).toContain('path="/terminos"');

    // La raíz / muestra PublicHomePage sin autenticación pero conserva retorno OAuth a /login
    expect(appSrc).toContain('PublicHomePage');
    expect(appSrc).toContain('hasOAuthCallbackParams');
  });

  it('3. Página principal, LoginPage, RegisterPage y AuthLayout incluyen enlaces visibles a /privacidad y /terminos', () => {
    const filesToCheck = [
      'src/features/public/PublicHomePage.tsx',
      'src/features/public/PublicSiteLayout.tsx',
      'src/features/auth/LoginPage.tsx',
      'src/features/auth/RegisterPage.tsx',
      'src/features/auth/AuthLayout.tsx',
    ];

    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(content).toContain('/privacidad');
      expect(content).toContain('/terminos');
    }

    const homeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/public/PublicHomePage.tsx'),
      'utf8'
    );
    expect(homeSrc).toContain('Finalidad de la plataforma');
    expect(homeSrc).toContain('/login');
    expect(homeSrc).toContain('/register');
  });

  it('4. Política de Privacidad y Condiciones del Servicio cubren Google OAuth, proveedores, normativa chilena y no inventan certificaciones ni consultan BD', () => {
    const privacySrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/public/PrivacyPolicyPage.tsx'),
      'utf8'
    );
    expect(privacySrc).toContain('Google OAuth');
    expect(privacySrc).toContain('Supabase');
    expect(privacySrc).toContain('Resend');
    expect(privacySrc).toContain('19.628');
    expect(privacySrc).toContain('21.719');
    expect(privacySrc).toContain('Google API Services User Data Policy');
    expect(privacySrc).toContain('pendiente de aprobación institucional');
    expect(privacySrc).not.toMatch(/ISO\s*27001|SOC\s*2/i);
    expect(privacySrc).not.toContain('getSupabaseClient');

    const termsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/public/TermsOfServicePage.tsx'),
      'utf8'
    );
    expect(termsSrc).toContain('Validación administrativa');
    expect(termsSrc).toContain('Suspensión y rechazo de cuentas');
    expect(termsSrc).toContain('Disponibilidad del servicio');
    expect(termsSrc).not.toContain('getSupabaseClient');
  });

  it('5. VinaBrandMark conserva el ícono de iglesia blanco sobre fondo naranjo institucional con esquinas redondeadas', () => {
    const brandSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ui/VinaBrandMark.tsx'),
      'utf8'
    );
    expect(brandSrc).toContain('bg-naranja-institucional');
    expect(brandSrc).toContain('text-white');
    expect(brandSrc).toContain('Church');
    expect(brandSrc).toMatch(/rounded-(lg|xl)/);
  });

  it('6. Configuración institucional y páginas públicas identifican vinaconnect.cl y cPanelHost Chile sin referencias obsoletas a Render ni migración de dominio', () => {
    const info = getInstitutionalConfig();
    expect(info.institutionalDomainNote).toBe(
      'Viña Connect está disponible en https://vinaconnect.cl, plataforma oficial de coordinación de servicios de la Iglesia Viña Los Ángeles.'
    );
    expect(info.hostingSummary).toContain('cPanelHost Chile');
    expect(info.hostingSummary).toContain('https://vinaconnect.cl');
    expect(info.hostingSummary).toContain('Supabase');
    expect(info.hostingSummary).toContain('infraestructura externa');
    expect(info.hostingSummary).toContain('Resend');
    expect(info.hostingSummary).toContain('preferencias de cada usuario');
    expect(info.hostingSummary).not.toMatch(/Render Static Site|vina-2\.onrender\.com/i);
    expect(info.lastUpdatedDate).toBe('1 de enero de 2027');
    expect(info.platformStage).toBe('Etapa de pruebas controladas');
    expect(
      info.pendingApprovalItems.some((item) => /dominio/i.test(item))
    ).toBe(false);

    const privacySrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/public/PrivacyPolicyPage.tsx'),
      'utf8'
    );
    expect(privacySrc).toContain('cPanelHost Chile');
    expect(privacySrc).toContain('https://vinaconnect.cl');
    expect(privacySrc).toContain('HTTPS');
    expect(privacySrc).toContain('infraestructura externa');
    expect(privacySrc).toContain('info.institutionalDomainNote');
    expect(privacySrc).toContain('correos de coordinación');
    expect(privacySrc).toContain('nombre completo');
    expect(privacySrc).not.toContain('pendiente de verificación');
    expect(privacySrc).not.toMatch(
      /Render Static Site|vina-2\.onrender\.com|migración futura/i
    );
    expect(privacySrc).not.toMatch(/todos los datos personales se almacenan en Chile/i);

    const termsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/public/TermsOfServicePage.tsx'),
      'utf8'
    );
    expect(termsSrc).toContain('https://vinaconnect.cl');
    expect(termsSrc).toContain('cPanelHost');
    expect(termsSrc).not.toMatch(
      /Render Static Site|vina-2\.onrender\.com|migración de dominio/i
    );

    for (const rel of [
      'src/features/public/PublicHomePage.tsx',
      'src/features/public/PublicSiteLayout.tsx',
    ]) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(content).not.toMatch(/Render Static Site|vina-2\.onrender\.com/i);
    }
  });
});
