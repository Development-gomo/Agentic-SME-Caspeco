import { buildArdManifest } from '../../../lib/agent/ard';
import { JSON_UTF8, staticResponse } from '../../../lib/agent/text/shared';

export const dynamic = 'force-static';

export async function GET(): Promise<Response> {
  return staticResponse(JSON.stringify(buildArdManifest(), null, 2), JSON_UTF8);
}
