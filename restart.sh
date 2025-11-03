pkill -f node.*server.mjs; sleep 1; nohup node src/server.mjs > server.log 2>&1 &
