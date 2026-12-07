// "use client";

// import { useEffect, useRef, useState } from "react";
// import keycloak from "../lib/keycloak";

// export default function KeycloakProvider({
//   children,
// }: {
//   children: React.ReactNode;
// }) {
//   const initialized = useRef(false);

//   const [authenticated, setAuthenticated] = useState(false);
//   const [loading, setLoading] = useState(true);

//   useEffect(() => {
//     // Prevent Keycloak from being initialized more than once
//     if (initialized.current) {
//       return;
//     }

//     initialized.current = true;

//     const initializeKeycloak = async () => {
//       try {
//         const auth = await keycloak.init({
//           onLoad: "login-required",
//           pkceMethod: "S256",
//           checkLoginIframe: false,
//         });

//         console.log("Keycloak authenticated:", auth);

//         if (auth) {
//           console.log("Username:", keycloak.tokenParsed?.preferred_username);
//           console.log("Access Token:", keycloak.token);

//           setAuthenticated(true);
//         } else {
//           setAuthenticated(false);
//         }
//       } catch (error) {
//         console.error("Keycloak initialization failed:", error);
//         setAuthenticated(false);
//       } finally {
//         setLoading(false);
//       }
//     };

//     initializeKeycloak();
//   }, []);

//   if (loading) {
//     return <div>Checking authentication...</div>;
//   }

//   if (!authenticated) {
//     return <div>Authentication failed</div>;
//   }

//   return <>{children}</>;
// }

"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import keycloak from "../lib/keycloak";
import AppLoading from './AppLoading';

export default function KeycloakProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const initialized = useRef(false);
  const pathname = usePathname();
  const hostedIdentityRoute = pathname.startsWith('/identity/');
  const [ready, setReady] = useState(hostedIdentityRoute);

  useEffect(() => {
    // Hosted login and registration have their own authentication flow. Avoid
    // delaying these public pages while Keycloak checks the browser SSO state.
    if (hostedIdentityRoute) {
      setReady(true);
      return;
    }
    if (initialized.current) {
      return;
    }

    initialized.current = true;

    keycloak
      .init({
        onLoad: "check-sso",
        pkceMethod: "S256",
        checkLoginIframe: false,
      })
      .then(() => {
        console.log("Keycloak initialized");
        console.log("Authenticated:", keycloak.authenticated);

        setReady(true);
      })
      .catch((error) => {
        console.error("Keycloak initialization failed:", error);
      });
  }, [hostedIdentityRoute]);

  useEffect(() => {
    if (hostedIdentityRoute) return;
    let lastAttempt = 0;
    const refreshOnActivity = () => {
      if (!keycloak.authenticated || document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastAttempt < 60000) return;
      lastAttempt = now;
      // Refresh credentials silently while the administrator is active; never reload the page.
      keycloak.updateToken(90).catch(() => {
        // Leave the page intact; the next protected request reports a session error.
      });
    };
    window.addEventListener('pointerdown', refreshOnActivity, { passive: true });
    window.addEventListener('keydown', refreshOnActivity);
    document.addEventListener('visibilitychange', refreshOnActivity);
    return () => {
      window.removeEventListener('pointerdown', refreshOnActivity);
      window.removeEventListener('keydown', refreshOnActivity);
      document.removeEventListener('visibilitychange', refreshOnActivity);
    };
  }, [hostedIdentityRoute]);

  if (!ready) {
    return <AppLoading />;
  }

  return <>{children}</>;
}
