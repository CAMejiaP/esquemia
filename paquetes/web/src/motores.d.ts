/**
 * La carpeta de cada motor que trae sus propios archivos. La pone motores.ts al compilar. MySQL y
 * MariaDB se pueden dejar fuera.
 */
declare const MOTORES: { sqlserver: string; mysql?: string; mariadb?: string };

/** La versión con cuentas que se une a la versión en línea, sin barra final. Vacía si no hay. */
declare const CUENTAS_EN: string;
