import { DatabaseHealth } from "../ports/database-health";
export class CheckReadiness {
  constructor(private readonly database: DatabaseHealth) {}
  async execute(): Promise<boolean> {
    return this.database.isReady();
  }
}
