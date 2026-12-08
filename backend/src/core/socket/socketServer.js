"use strict";

const { Server } =
    require("socket.io");
const presenceRegistry = require("../presence/presenceRegistry");

let io = null;

let initialized = false;

let connectionCount = 0;

const MAX_CONNECTIONS =
    Number(
        process.env.SOCKET_MAX_CONNECTIONS
    ) || 10000;

function validateServer(server) {

    if (
        !server ||
        typeof server.on !== "function"
    ) {

        throw new Error(
            "Valid HTTP server required"
        );
    }
}

function initializeSocket(server) {

    if (
        initialized &&
        io
    ) {

        return io;
    }

    validateServer(server);

    io =
        new Server(server, {

            cors: {

                origin:
                    process.env.SOCKET_ORIGIN || true,

                credentials:
                    true
            },

            serveClient:
                false,

            transports: [
                "websocket",
                "polling"
            ],

            connectTimeout:
                10000
        });

    io.use(
        function (
            socket,
            next
        ) {

            if (
                connectionCount >=
                MAX_CONNECTIONS
            ) {

                return next(
                    new Error(
                        "Maximum connections reached"
                    )
                );
            }

            next();
        }
    );

    io.on(
        "connection",
        function (
            socket
        ) {

            connectionCount++;

            socket.data.connectedAt =
                Date.now();

            socket.on("join_tenant", function (payload = {}) {
                try {
                    const tid = parseInt(payload.tenantId || payload, 10);
                    if (tid) {
                        socket.join(`tenant_${tid}`);
                        if (payload.userId) {
                            socket.join(`tenant_${tid}_user_${String(payload.userId)}`);
                        }
                    }
                    if (payload && (payload.userId || payload.role)) {
                        presenceRegistry.markSocketOnline({
                            userId: payload.userId,
                            tenantId: tid || 1,
                            role: payload.role,
                            displayName: payload.displayName || payload.userName || payload.name,
                            socketId: socket.id
                        });
                    }
                } catch { }
            });

            socket.on("presence_register", function (payload = {}) {
                try {
                    if (payload && (payload.userId || payload.role)) {
                        presenceRegistry.markSocketOnline({
                            userId: payload.userId,
                            tenantId: payload.tenantId || 1,
                            role: payload.role,
                            displayName: payload.displayName || payload.userName || payload.name,
                            socketId: socket.id
                        });
                    }
                } catch { }
            });

            socket.on("join_mobile_location_watch", function (payload = {}) {
                try {
                    const tid = parseInt(payload.tenantId || 1, 10) || 1;
                    const deviceId = String(payload.deviceId || "").trim();
                    if (deviceId) {
                        socket.join(`loc_tenant_${tid}_device_${deviceId}`);
                    }
                } catch { }
            });

            socket.on("leave_mobile_location_watch", function (payload = {}) {
                try {
                    const tid = parseInt(payload.tenantId || 1, 10) || 1;
                    const deviceId = String(payload.deviceId || "").trim();
                    if (deviceId) {
                        socket.leave(`loc_tenant_${tid}_device_${deviceId}`);
                    }
                } catch { }
            });

            socket.on("join_call_room", function (payload = {}) {
                try {
                    const room = String(payload.roomCode || payload.roomId || payload.callId || "").trim();
                    const callId = String(payload.callId || "").trim();
                    const tid = parseInt(payload.tenantId || 1, 10) || 1;
                    if (!room) return;
                    const canonicalRoomKey = `call_room_${room}`;
                    const tenantRoomKey = `call_${tid}_${room}`;
                    socket.join(canonicalRoomKey);
                    socket.join(tenantRoomKey);
                    if (callId && callId !== room) {
                        socket.join(`call_id_${callId}`);
                    }
                    socket.data.activeCallRoom = canonicalRoomKey;
                    socket.data.activeTenantCallRoom = tenantRoomKey;
                    socket.to(canonicalRoomKey).emit("call_participant_joined", {
                        socketId: socket.id,
                        callId: callId || room,
                        roomCode: room,
                        tenantId: tid,
                        peerKey: payload.peerKey || null,
                        peerSessionId: payload.peerSessionId || null,
                        userId: payload.userId || null,
                        userName: payload.userName || "Participant",
                        userRole: payload.userRole || "MEMBER",
                        mediaMode: payload.mediaMode || "VIDEO",
                        joinedAt: new Date().toISOString()
                    });
                } catch { }
            });

            socket.on("leave_call_room", function (payload = {}) {
                try {
                    const room = String(payload.roomCode || payload.roomId || payload.callId || "").trim();
                    const callId = String(payload.callId || "").trim();
                    const tid = parseInt(payload.tenantId || 1, 10) || 1;
                    if (!room) return;
                    const canonicalRoomKey = `call_room_${room}`;
                    const tenantRoomKey = `call_${tid}_${room}`;
                    socket.leave(canonicalRoomKey);
                    socket.leave(tenantRoomKey);
                    if (callId && callId !== room) {
                        socket.leave(`call_id_${callId}`);
                    }
                    socket.to(canonicalRoomKey).emit("call_participant_left", {
                        socketId: socket.id,
                        callId: callId || room,
                        roomCode: room,
                        peerKey: payload.peerKey || null,
                        userId: payload.userId || null,
                        userName: payload.userName || "Participant"
                    });
                } catch { }
            });

            socket.on("webrtc_signal", function (payload = {}) {
                try {
                    const room = String(payload.roomCode || payload.roomId || payload.callId || "").trim();
                    if (!room) return;
                    const canonicalRoomKey = `call_room_${room}`;
                    socket.to(canonicalRoomKey).emit("webrtc_signal", {
                        ...payload,
                        fromSocketId: socket.id,
                        relayedAt: new Date().toISOString()
                    });
                } catch { }
            });

            socket.on(
                "disconnect",
                function () {
                    try { presenceRegistry.markSocketDisconnected(socket.id); } catch { }
                    connectionCount--;

                    if (
                        connectionCount < 0
                    ) {

                        connectionCount = 0;
                    }
                }
            );

            socket.on(
                "error",
                function (
                    error
                ) {

                    console.error(
                        "SOCKET ERROR:",
                        error.message
                    );
                }
            );
        }
    );

    initialized =
        true;

    console.log(`
====================================
SOCKET INITIALIZED
====================================
`);

    return io;
}

function getIO() {

    return io;
}

function emit(
    event,
    payload
) {

    try {

        if (
            !io
        ) {

            return false;
        }

        if (
            typeof event !== "string" ||
            !event.trim()
        ) {

            return false;
        }

        io.emit(
            event,
            payload || {}
        );

        return true;

    } catch {

        return false;
    }
}

function emitToRoom(
    room,
    event,
    payload
) {

    try {

        if (
            !io
        ) {

            return false;
        }

        io.to(room).emit(
            event,
            payload || {}
        );

        return true;

    } catch {

        return false;
    }
}

function getSocketStats() {

    return Object.freeze({

        initialized,

        activeConnections:
            connectionCount,

        maxConnections:
            MAX_CONNECTIONS
    });
}

function getSocketHealth() {

    return Object.freeze({

        healthy:
            initialized,

        activeConnections:
            connectionCount,

        timestamp:
            new Date().toISOString()
    });
}

async function shutdownSocket() {

    try {

        if (
            !io
        ) {

            return true;
        }

        await io.close();

        io = null;

        initialized = false;

        connectionCount = 0;

        return true;

    } catch {

        return false;
    }
}

function emitToTenant(
    tenantId,
    event,
    payload
) {
    try {
        if (!io) return false;
        const tid = parseInt(tenantId, 10);
        if (!tid) return false;
        io.to(`tenant_${tid}`).emit(event, payload || {});
        return true;
    } catch {
        return false;
    }
}

module.exports =
    Object.freeze({

        initializeSocket,

        getIO,

        emit,

        emitToRoom,

        emitToTenant,

        getSocketStats,

        getSocketHealth,

        shutdownSocket
    });