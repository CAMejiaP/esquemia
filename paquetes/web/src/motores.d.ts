/**
 * La carpeta de cada motor que trae sus propios archivos. La pone motores.ts al compilar. MySQL y
 * MariaDB se pueden dejar fuera.
 */
declare const MOTORES: { sqlserver: string; mysql?: string; mariadb?: string };
