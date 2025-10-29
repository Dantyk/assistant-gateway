# Quick memory test - sends request and checks for memory logs
# Note: better-sqlite3 may not work on Windows, but we can still check logs

Write-Host "🧪 Testing Memory System Integration..." -ForegroundColor Cyan
Write-Host ""
Write-Host "1️⃣  Starting server..." -ForegroundColor Yellow

# Kill any existing server
Get-Process -Name "node" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*server.mjs*" } | Stop-Process -Force

# Start server in background
$serverJob = Start-Job -ScriptBlock {
    Set-Location "\\192.168.1.195\pi\assistant-gateway"
    node src/server.mjs 2>&1
}

Write-Host "   Server Job ID: $($serverJob.Id)" -ForegroundColor Gray

# Wait for server to start
Write-Host "2️⃣  Waiting for server to start..." -ForegroundColor Yellow
Start-Sleep -Seconds 5

# Check if job is still running
if ($serverJob.State -ne "Running") {
    Write-Host "❌ Server failed to start!" -ForegroundColor Red
    Receive-Job $serverJob
    Remove-Job $serverJob
    exit 1
}

Write-Host "3️⃣  Sending test request..." -ForegroundColor Yellow
try {
    $response = Invoke-RestMethod -Uri "http://localhost:7777/api/command" `
        -Method POST `
        -Headers @{"Cookie"="user_id=lubo"} `
        -ContentType "application/json" `
        -Body '{"input":"turn on living room lights"}' `
        -TimeoutSec 15
    
    Write-Host "✅ Response received" -ForegroundColor Green
} catch {
    Write-Host "❌ Request failed: $_" -ForegroundColor Red
    $response = $null
}

Write-Host ""
Write-Host "4️⃣  Checking server logs for memory operations..." -ForegroundColor Yellow
Write-Host ""

# Get server output
Start-Sleep -Seconds 2
$logs = Receive-Job $serverJob

# Check for memory operations
$memoryBuildingFound = $logs | Select-String "🧠 \[MEMORY\] Building memory fragment"
$memoryAddedFound = $logs | Select-String "🧠 \[MEMORY\] Memory fragment added"
$eventSavingFound = $logs | Select-String "🧠 \[MEMORY\] Saving event"
$summarizerFound = $logs | Select-String "\[memory-summarizer\] Profile"

if ($memoryBuildingFound) {
    Write-Host "✅ Memory fragment building: FOUND" -ForegroundColor Green
    Write-Host "   $($memoryBuildingFound[-1])" -ForegroundColor Gray
} else {
    Write-Host "❌ Memory fragment building: NOT FOUND" -ForegroundColor Red
}

if ($memoryAddedFound) {
    Write-Host "✅ Memory fragment injection: FOUND" -ForegroundColor Green
    Write-Host "   $($memoryAddedFound[-1])" -ForegroundColor Gray
} else {
    Write-Host "❌ Memory fragment injection: NOT FOUND" -ForegroundColor Red
}

if ($eventSavingFound) {
    Write-Host "✅ Event saving: FOUND" -ForegroundColor Green
    Write-Host "   $($eventSavingFound[-1])" -ForegroundColor Gray
} else {
    Write-Host "❌ Event saving: NOT FOUND" -ForegroundColor Red
}

if ($summarizerFound) {
    Write-Host "✅ Summarization check: FOUND" -ForegroundColor Green
    Write-Host "   $($summarizerFound[-1])" -ForegroundColor Gray
} else {
    Write-Host "❌ Summarization check: NOT FOUND" -ForegroundColor Red
}

Write-Host ""
Write-Host "5️⃣  Checking response..." -ForegroundColor Yellow
if ($response) {
    Write-Host "✅ Reply: $($response.reply)" -ForegroundColor Green
} else {
    Write-Host "❌ No valid response" -ForegroundColor Red
}

Write-Host ""
Write-Host "6️⃣  Fetching saved memory via API..." -ForegroundColor Yellow
try {
    $memory = Invoke-RestMethod -Uri "http://localhost:7777/api/memory?profile=smarthome&actor=lubo"
    Write-Host "✅ Memory API response:" -ForegroundColor Green
    $memory | ConvertTo-Json -Depth 5
} catch {
    Write-Host "⚠️  Memory API call failed (expected on Windows if better-sqlite3 not installed)" -ForegroundColor Yellow
    Write-Host "   Error: $_" -ForegroundColor Gray
}

Write-Host ""
Write-Host "7️⃣  Cleanup..." -ForegroundColor Yellow
Stop-Job $serverJob
Remove-Job $serverJob

Write-Host ""
Write-Host "📋 Summary:" -ForegroundColor Cyan

# Final check
if ($memoryBuildingFound -or $memoryAddedFound -or $eventSavingFound) {
    Write-Host "🎉 Memory system is ACTIVE!" -ForegroundColor Green
    Write-Host "   Note: Full functionality requires better-sqlite3 on Linux/RPi" -ForegroundColor Gray
    exit 0
} else {
    Write-Host "⚠️  Memory system NOT detected in logs" -ForegroundColor Yellow
    Write-Host "   This may be expected on Windows (better-sqlite3 issue)" -ForegroundColor Gray
    Write-Host ""
    Write-Host "   Recent server logs:" -ForegroundColor Gray
    $logs | Select-Object -Last 20
    exit 1
}
