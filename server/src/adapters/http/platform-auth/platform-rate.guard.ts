import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { BlockList, isIP } from "node:net";
import { Request, Response } from "express";
export const PLATFORM_IP_LIMITER = Symbol("PLATFORM_IP_LIMITER");
export const PLATFORM_TRUSTED_PROXIES = Symbol("PLATFORM_TRUSTED_PROXIES");
export interface PlatformIpLimiterPort {
  consume(address: string, requestId: string): Promise<boolean>;
}
function normalize(value: string): string {
  return value.startsWith("::ffff:") && isIP(value.slice(7)) === 4
    ? value.slice(7)
    : value;
}
export class TrustedPlatformProxies {
  private readonly list = new BlockList();
  constructor(config: string) {
    for (const entry of config
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)) {
      const parts = entry.split("/");
      const address = normalize(parts[0]);
      const family = isIP(address);
      if (
        parts.length > 2 ||
        !family ||
        (parts.length === 2 && !/^(0|[1-9]\d*)$/.test(parts[1]))
      )
        throw new Error("Invalid trusted proxy configuration");
      const bits =
        parts.length === 2 ? Number(parts[1]) : family === 4 ? 32 : 128;
      if (bits < 0 || bits > (family === 4 ? 32 : 128))
        throw new Error("Invalid trusted proxy configuration");
      this.list.addSubnet(address, bits, family === 4 ? "ipv4" : "ipv6");
    }
  }
  source(peer: string, forwarded: string | string[] | undefined): string {
    const address = normalize(peer);
    const family = isIP(address);
    if (!family) throw new Error("Invalid peer address");
    if (!this.list.check(address, family === 4 ? "ipv4" : "ipv6"))
      return address;
    if (typeof forwarded !== "string" || forwarded.includes(","))
      throw new Error("Invalid forwarded address");
    const result = normalize(forwarded.trim());
    if (!isIP(result)) throw new Error("Invalid forwarded address");
    return result;
  }
}
@Injectable()
export class PlatformRateGuard implements CanActivate {
  constructor(
    @Inject(PLATFORM_IP_LIMITER)
    private readonly limiter: PlatformIpLimiterPort,
    @Inject(PLATFORM_TRUSTED_PROXIES)
    private readonly proxies: TrustedPlatformProxies,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const peer = request.socket.remoteAddress,
      id = response.getHeader("x-request-id");
    if (!peer || typeof id !== "string")
      throw new ServiceUnavailableException("Service unavailable");
    let allowed: boolean;
    try {
      const source = this.proxies.source(
        peer,
        request.headers["x-forwarded-for"],
      );
      allowed = await this.limiter.consume(source, id);
    } catch {
      throw new ServiceUnavailableException("Service unavailable");
    }
    if (!allowed) throw new HttpException("Too many requests", 429);
    return true;
  }
}
