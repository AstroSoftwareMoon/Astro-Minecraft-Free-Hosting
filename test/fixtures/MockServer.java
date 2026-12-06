// A tiny fake Minecraft server used by the test-suite and for demo screenshots.
// It prints Paper-like logs, answers console commands and Server List Ping requests.
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;

public class MockServer {
    static final List<String> players = new CopyOnWriteArrayList<>();
    static final DateTimeFormatter F = DateTimeFormatter.ofPattern("HH:mm:ss");
    static String motd = "A Minecraft Server";
    static int maxPlayers = 20;

    static void log(String level, String msg) {
        System.out.println("[" + LocalTime.now().format(F) + " " + level + "]: " + msg);
        System.out.flush();
    }

    public static void main(String[] args) throws Exception {
        int port = 25565;
        Path props = Paths.get("server.properties");
        if (Files.exists(props)) {
            for (String line : Files.readAllLines(props)) {
                if (line.startsWith("server-port=")) port = Integer.parseInt(line.substring(12).trim());
                if (line.startsWith("motd=")) motd = line.substring(5);
                if (line.startsWith("max-players=")) maxPlayers = Integer.parseInt(line.substring(12).trim());
            }
        }
        long t0 = System.currentTimeMillis();
        log("INFO", "Environment: Environment[sessionHost=https://sessionserver.mojang.com, name=PROD]");
        log("INFO", "Loaded 1290 recipes");
        log("INFO", "Starting minecraft server version 1.21.4");
        log("INFO", "Loading properties");
        log("INFO", "This server is running Paper version 1.21.4-232 (MC: 1.21.4)");
        log("INFO", "Server Ping Player Sample Count: 12");
        log("INFO", "Using 4 threads for Netty based IO");
        log("INFO", "Default game type: SURVIVAL");
        log("INFO", "Generating keypair");
        log("INFO", "Starting Minecraft server on *:" + port);
        log("INFO", "Preparing level \"world\"");
        Thread.sleep(400);
        log("INFO", "Preparing spawn area: 0%");
        Thread.sleep(300);
        log("INFO", "Preparing spawn area: 51%");
        Thread.sleep(300);
        log("INFO", "\u001b[32mPreparing spawn area: 100%\u001b[0m");
        log("INFO", "Running delayed init tasks");
        ServerSocket ss = new ServerSocket();
        ss.setReuseAddress(true);
        ss.bind(new InetSocketAddress("0.0.0.0", port));
        Thread net = new Thread(() -> acceptLoop(ss));
        net.setDaemon(true);
        net.start();
        double secs = (System.currentTimeMillis() - t0) / 1000.0;
        log("INFO", String.format(Locale.ROOT, "Done (%.3fs)! For help, type \"help\"", secs));
        if (System.getenv("MOCK_PLAYERS") == null || !"0".equals(System.getenv("MOCK_PLAYERS"))) {
            Thread sim = new Thread(() -> {
                String[] names = {"Steve", "Alex", "Notch_Fan", "CreeperQueen", "Builder_42"};
                try {
                    for (String n : names) {
                        Thread.sleep(1200);
                        players.add(n);
                        log("INFO", n + " joined the game");
                    }
                    Thread.sleep(800);
                    log("INFO", "<Alex> hola a todos!! :D");
                    log("INFO", "<Steve> que buen server");
                } catch (InterruptedException ignored) { }
            });
            sim.setDaemon(true);
            sim.start();
        }
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        String line;
        while ((line = in.readLine()) != null) {
            String cmd = line.trim();
            if (cmd.isEmpty()) continue;
            String[] parts = cmd.split(" ", 2);
            switch (parts[0]) {
                case "stop":
                    log("INFO", "Stopping the server");
                    log("INFO", "Stopping server");
                    log("INFO", "Saving players");
                    log("INFO", "Saving worlds");
                    log("INFO", "Saving chunks for level 'ServerLevel[world]'/minecraft:overworld");
                    log("INFO", "ThreadedAnvilChunkStorage (world): All chunks are saved");
                    ss.close();
                    System.exit(0);
                    break;
                case "list":
                    log("INFO", "There are " + players.size() + " of a max of " + maxPlayers + " players online: " + String.join(", ", players));
                    break;
                case "say":
                    log("INFO", "[Server] " + (parts.length > 1 ? parts[1] : ""));
                    break;
                case "tps":
                    log("INFO", "TPS from last 1m, 5m, 15m: 20.0, 20.0, 20.0");
                    break;
                case "op":
                    log("INFO", "Made " + (parts.length > 1 ? parts[1] : "?") + " a server operator");
                    break;
                case "kick":
                    if (parts.length > 1) { players.remove(parts[1].split(" ")[0]); log("INFO", "Kicked " + parts[1].split(" ")[0] + ": Kicked by an operator"); log("INFO", parts[1].split(" ")[0] + " left the game"); }
                    break;
                case "save-all": log("INFO", "Saving the game (this may take a moment!)"); log("INFO", "Saved the game"); break;
                case "save-off": log("INFO", "Automatic saving is now disabled"); break;
                case "save-on": log("INFO", "Automatic saving is now enabled"); break;
                case "crash": System.exit(3); break;
                default:
                    log("INFO", "Unknown or incomplete command, see below for error");
            }
        }
    }

    static void acceptLoop(ServerSocket ss) {
        while (!ss.isClosed()) {
            try {
                Socket s = ss.accept();
                Thread t = new Thread(() -> handle(s));
                t.setDaemon(true);
                t.start();
            } catch (IOException e) { return; }
        }
    }

    static int readVarInt(DataInputStream in) throws IOException {
        int value = 0, pos = 0;
        while (true) {
            int b = in.readUnsignedByte();
            value |= (b & 0x7F) << pos;
            if ((b & 0x80) == 0) return value;
            pos += 7;
            if (pos >= 32) throw new IOException("VarInt too big");
        }
    }

    static void writeVarInt(DataOutputStream out, int v) throws IOException {
        while ((v & ~0x7F) != 0) { out.writeByte((v & 0x7F) | 0x80); v >>>= 7; }
        out.writeByte(v);
    }

    static void handle(Socket s) {
        try (s) {
            s.setSoTimeout(5000);
            DataInputStream in = new DataInputStream(new BufferedInputStream(s.getInputStream()));
            DataOutputStream out = new DataOutputStream(s.getOutputStream());
            // Optional PROXY protocol v2 header
            in.mark(16);
            byte[] sig = new byte[12];
            in.readFully(sig);
            if (sig[0] == 0x0D && sig[1] == 0x0A && sig[7] == 0x51) {
                in.readUnsignedByte(); in.readUnsignedByte();
                int len = in.readUnsignedShort();
                in.readFully(new byte[len]);
            } else {
                in.reset();
            }
            readVarInt(in); // length
            int id = readVarInt(in);
            if (id != 0) return;
            readVarInt(in); // protocol
            int hl = readVarInt(in); in.readFully(new byte[hl]);
            in.readUnsignedShort();
            int next = readVarInt(in);
            if (next != 1) return;
            readVarInt(in); readVarInt(in); // status request
            StringBuilder sample = new StringBuilder();
            for (String p : players) {
                if (sample.length() > 0) sample.append(',');
                sample.append("{\"name\":\"").append(p).append("\",\"id\":\"00000000-0000-0000-0000-000000000000\"}");
            }
            String json = "{\"version\":{\"name\":\"Paper 1.21.4\",\"protocol\":769},\"players\":{\"max\":" + maxPlayers + ",\"online\":" + players.size()
                + ",\"sample\":[" + sample + "]},\"description\":{\"text\":\"" + motd.replace("\\", "\\\\").replace("\"", "\\\"") + "\"}}";
            byte[] js = json.getBytes(StandardCharsets.UTF_8);
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            DataOutputStream b = new DataOutputStream(body);
            writeVarInt(b, 0);
            writeVarInt(b, js.length);
            b.write(js);
            writeVarInt(out, body.size());
            out.write(body.toByteArray());
            out.flush();
            // ping/pong
            try {
                readVarInt(in); int pid = readVarInt(in);
                if (pid == 1) { long v = in.readLong(); writeVarInt(out, 9); out.writeByte(1); out.writeLong(v); out.flush(); }
            } catch (IOException ignored) { }
        } catch (Exception ignored) { }
    }
}
