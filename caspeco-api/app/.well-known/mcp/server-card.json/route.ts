import { SERVER_CARD_MEDIA_TYPE, buildServerCard } from '../../../../lib/agent/ard';
import { staticResponse } from '../../../../lib/agent/text/shared';

export const dynamic = 'force-static';

/** MCP Server Card (SEP-2127 extension). Content type per the task; fall back to application/json if a client objects. */
export async function GET(): Promise<Response> {
  return staticResponse(JSON.stringify(buildServerCard(), null, 2), `${SERVER_CARD_MEDIA_TYPE}; charset=utf-8`);
}
