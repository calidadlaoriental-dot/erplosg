/**
 * Configuración de entorno — APPCC Obrador Ventilla
 * En Netlify puedes sustituir este archivo en el deploy o inyectar variables.
 * No colocar service_role aquí: solo anon key de cliente.
 */
(function (g) {
  "use strict";
  g.APPCC_ENV = {
    appId: "appcc-ventilla",
    combinedFrom: "netlify dulcet-mandazi-59b169 + APPCC_PRODUCT modular structure",
    appVersion: "9.10.163",
    supabase: {
      /* false = no llama a Supabase (app 100% local). Odoo sigue aparte. */
      cloudEnabled: true,
      /* Si la nube falla, la app sigue en local (PIN, registros en el dispositivo) */
      staticOkWithoutCloud: true,
      url: "https://cogujenbhfgwbtgvuzyp.supabase.co",
      anonKey:
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNvZ3VqZW5iaGZnd2J0Z3Z1enlwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMTU5NDgsImV4cCI6MjExMTc5MTk0OH0.A0AhWc1b6qmqD8bVwSislVOmKiLBfdIykh7ROTBi-XY",
      table: "registros",
      /**
       * Autenticación Supabase (Auth):
       * - "anon_key"  = solo clave anon (como hasta ahora; requiere RLS permisiva)
       * - "anonymous" = sesión anónima por dispositivo (activar Anonymous en dashboard)
       * - "password"  = un usuario planta compartido (email+password abajo)
       */
      authMode: "device",
      authEmail: "",
      authPassword: "",
    },
    webhook: {
      /* URL del receptor Netlify (informativo en UI) */
      url: "/.netlify/functions/webhook-realtime",
    },
    realtime: {
      enabled: true,
      table: "registros",
      /* Notificaciones locales al recibir cambios en vivo */
      notifyOnRemote: true,
    },
    sync: {
      pushIntervalMs: 12000,
      pullIntervalMs: 20000,
      pullBatchSize: 300,
      backoff: {
        mode: "full" /* exponential | full | equal */,
        realtimeBaseMs: 1000,
        realtimeMaxMs: 30000,
        outboxBaseMs: 2000,
        outboxMaxMs: 300000,
        outboxMaxAttempts: 8,
      },
      circuit: {
        failureThreshold: 5,
        successThreshold: 2,
        openMs: 30000,
      },
    },
    erp: {
      provider: "odoo",
      enabled: false,
      /* true = la app pide productos/recetas a Odoo cada 30 min */
      autoPull: true,
      /**
       * URL de TU API/proxy Odoo (la que tú montes).
       * Debe aceptar POST JSON-RPC hacia Odoo (o reenviar a /jsonrpc).
       * Ejemplos:
       *   https://tu-api.tudominio.com/odoo
       *   https://proyecto.vercel.app/api/odoo-proxy
       * También se configura en la app: Calidad → Integración Odoo.
       */
      baseUrl: "",
      proxyToken: "",
      odooDb: "",
      odooUser: "",
      odooPassword: "",
      apiKey: "",
    },
    push: {
      /* Clave pública VAPID (Web Push). Sin ella: avisos locales en el dispositivo.
         Generar: npx web-push generate-vapid-keys
         La clave privada solo en servidor/Netlify Function al enviar push. */
      vapidPublicKey: "BNpaxy9CiXtLsWB2MvJ-KywCvJI13hbrSlrBTwEqLEdRw08pSApGjtcVPT7cUQrP1o7sdlavsGv-Z8m37xGecP8",
    },
    iot: {
      /* Gateway MQTT local (node gateway/mqtt-gateway.js) */
      gatewayUrl: "http://127.0.0.1:8790",
      enabled: true,
    },
    storage: {
      dbName: "appcc_ventilla_product",
      dbVersion: 1,
      maxRecordsPerType: 1500,
      schemaVersion: 4,
    },
  };
})(window);
