/** Node id prefix of an Area's connections tables (one per open column). */
export const CONNECTIONS_NODE_PREFIX = 'luxdb-connections:';
export const connectionsNodeId = (panelId: string) =>
    `${CONNECTIONS_NODE_PREFIX}${panelId}`;
/** Handle the dashed line from the column reaches on a connections table. */
export const CONNECTIONS_HANDLE_ID = 'connections_in';
