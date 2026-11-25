import "reflect-metadata";
import { DataSource } from "typeorm";
import { readConfig } from "../../config";
export default new DataSource({
  type: "postgres",
  url: readConfig(process.env).databaseUrl,
  migrations: [__dirname + "/migrations/*.js"],
  synchronize: false,
  migrationsRun: false,
});
