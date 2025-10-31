#!/usr/bin/env node
/**
 * Test script: Error Model
 * 
 * Tests:
 * 1. AppError creation and serialization
 * 2. Error factory methods
 * 3. Error wrapping
 * 4. Retryability detection
 * 5. Legacy format compatibility
 * 
 * Usage:
 *   node test/test-error-model.mjs
 */

import { AppError, Errors, wrapError, isRetryable } from '../src/core/errors/app-error.mjs';

function testAppErrorCreation() {
  console.log('\n🧪 Test 1: AppError Creation\n');
  
  const err = new AppError('ERR_TEST', 'Test error message', {
    category: 'test',
    httpStatus: 400,
    retryable: false,
    details: { foo: 'bar' },
  });
  
  console.log('  Created AppError:', {
    code: err.code,
    message: err.message,
    category: err.category,
    httpStatus: err.httpStatus,
    retryable: err.retryable,
    details: err.details,
  });
  
  console.assert(err.code === 'ERR_TEST', 'Code mismatch');
  console.assert(err.message === 'Test error message', 'Message mismatch');
  console.assert(err.httpStatus === 400, 'HTTP status mismatch');
  console.assert(err.retryable === false, 'Retryable mismatch');
  
  console.log('✅ Test 1 PASSED\n');
  return true;
}

function testErrorFactories() {
  console.log('\n🧪 Test 2: Error Factory Methods\n');
  
  const tests = [
    {
      name: 'Unauthorized',
      fn: () => Errors.Unauthorized(),
      expectedCode: 'ERR_UNAUTHORIZED',
      expectedStatus: 401,
      expectedRetryable: false,
    },
    {
      name: 'Forbidden',
      fn: () => Errors.Forbidden('Access denied'),
      expectedCode: 'ERR_FORBIDDEN',
      expectedStatus: 403,
      expectedRetryable: false,
    },
    {
      name: 'BadRequest',
      fn: () => Errors.BadRequest('Invalid input'),
      expectedCode: 'ERR_BAD_REQUEST',
      expectedStatus: 400,
      expectedRetryable: false,
    },
    {
      name: 'NotFound',
      fn: () => Errors.NotFound('User', '123'),
      expectedCode: 'ERR_NOT_FOUND',
      expectedStatus: 404,
      expectedRetryable: false,
    },
    {
      name: 'Timeout',
      fn: () => Errors.Timeout('Operation timeout'),
      expectedCode: 'ERR_TIMEOUT',
      expectedStatus: 504,
      expectedRetryable: true,
    },
    {
      name: 'NetworkError',
      fn: () => Errors.NetworkError('Connection failed'),
      expectedCode: 'ERR_NETWORK',
      expectedStatus: 502,
      expectedRetryable: true,
    },
    {
      name: 'RateLimitExceeded',
      fn: () => Errors.RateLimitExceeded('user123', 60),
      expectedCode: 'ERR_RATE_LIMIT',
      expectedStatus: 429,
      expectedRetryable: true,
    },
  ];
  
  let passed = 0;
  
  for (const test of tests) {
    const err = test.fn();
    
    const ok = (
      err.code === test.expectedCode &&
      err.httpStatus === test.expectedStatus &&
      err.retryable === test.expectedRetryable
    );
    
    if (ok) {
      console.log(`  ✓ ${test.name}: code=${err.code}, status=${err.httpStatus}, retryable=${err.retryable}`);
      passed++;
    } else {
      console.log(`  ✗ ${test.name}: FAILED`);
      console.log(`    Expected: ${test.expectedCode}, ${test.expectedStatus}, ${test.expectedRetryable}`);
      console.log(`    Got: ${err.code}, ${err.httpStatus}, ${err.retryable}`);
    }
  }
  
  console.log(`\n✅ Test 2: ${passed}/${tests.length} factories passed\n`);
  return passed === tests.length;
}

function testSerialization() {
  console.log('\n🧪 Test 3: Error Serialization\n');
  
  const err = Errors.Forbidden('Access denied', { reason: 'insufficient_permissions' });
  
  // JSON format
  const json = err.toJSON();
  console.log('  JSON format:', json);
  
  console.assert(json.code === 'ERR_FORBIDDEN', 'JSON code mismatch');
  console.assert(json.message === 'Access denied', 'JSON message mismatch');
  console.assert(json.category === 'auth', 'JSON category mismatch');
  console.assert(json.retryable === false, 'JSON retryable mismatch');
  console.assert(json.details.reason === 'insufficient_permissions', 'JSON details mismatch');
  
  // Legacy format
  const legacy = err.toLegacy();
  console.log('  Legacy format:', legacy);
  
  console.assert(legacy.ok === false, 'Legacy ok mismatch');
  console.assert(legacy.error === 'Access denied', 'Legacy error mismatch');
  console.assert(legacy.code === 'ERR_FORBIDDEN', 'Legacy code mismatch');
  
  console.log('✅ Test 3 PASSED\n');
  return true;
}

function testErrorWrapping() {
  console.log('\n🧪 Test 4: Error Wrapping\n');
  
  // Wrap native Error
  const nativeErr = new Error('Something went wrong');
  const wrapped = wrapError(nativeErr);
  
  console.log('  Wrapped native Error:', {
    code: wrapped.code,
    message: wrapped.message,
    category: wrapped.category,
    hasCause: !!wrapped.cause,
  });
  
  console.assert(wrapped instanceof AppError, 'Not an AppError');
  console.assert(wrapped.code === 'ERR_INTERNAL', 'Code mismatch');
  console.assert(wrapped.message === 'Something went wrong', 'Message mismatch');
  console.assert(wrapped.cause === nativeErr, 'Cause not preserved');
  
  // Wrap string
  const wrappedString = wrapError('String error');
  console.assert(wrappedString instanceof AppError, 'String not wrapped');
  console.assert(wrappedString.message === 'String error', 'String message mismatch');
  
  // Wrap AppError (should return as-is)
  const appErr = Errors.BadRequest('Test');
  const wrappedApp = wrapError(appErr);
  console.assert(wrappedApp === appErr, 'AppError not returned as-is');
  
  console.log('✅ Test 4 PASSED\n');
  return true;
}

function testRetryability() {
  console.log('\n🧪 Test 5: Retryability Detection\n');
  
  const tests = [
    { err: Errors.Timeout(), expected: true },
    { err: Errors.NetworkError(), expected: true },
    { err: Errors.ServiceUnavailable('api'), expected: true },
    { err: Errors.RateLimitExceeded('user'), expected: true },
    { err: Errors.BadRequest(), expected: false },
    { err: Errors.Forbidden(), expected: false },
    { err: Errors.NotFound('resource', '123'), expected: false },
    { err: new Error('ETIMEDOUT'), expected: true },
    { err: new Error('ECONNREFUSED'), expected: true },
    { err: new Error('Invalid input'), expected: false },
  ];
  
  let passed = 0;
  
  for (const test of tests) {
    const result = isRetryable(test.err);
    const ok = result === test.expected;
    
    if (ok) {
      console.log(`  ✓ ${test.err.message.substring(0, 30)}: retryable=${result}`);
      passed++;
    } else {
      console.log(`  ✗ ${test.err.message}: expected ${test.expected}, got ${result}`);
    }
  }
  
  console.log(`\n✅ Test 5: ${passed}/${tests.length} retryability checks passed\n`);
  return passed === tests.length;
}

function testErrorChaining() {
  console.log('\n🧪 Test 6: Error Chaining (Cause)\n');
  
  const originalErr = new Error('Database connection failed');
  const wrappedErr = Errors.Internal('Failed to fetch user', { userId: 123 }, originalErr);
  
  console.log('  Wrapped error:', {
    message: wrappedErr.message,
    code: wrappedErr.code,
    hasCause: !!wrappedErr.cause,
    causeMessage: wrappedErr.cause?.message,
  });
  
  console.assert(wrappedErr.cause === originalErr, 'Cause not preserved');
  console.assert(wrappedErr.stack.includes('Caused by:'), 'Stack trace not chained');
  
  console.log('  Stack trace includes cause: ✓');
  console.log('✅ Test 6 PASSED\n');
  return true;
}

function testSpecificErrors() {
  console.log('\n🧪 Test 7: Specific Error Types\n');
  
  // MissingField
  const missing = Errors.MissingField('email');
  console.assert(missing.details.field === 'email', 'MissingField details');
  console.log('  ✓ MissingField');
  
  // InvalidField
  const invalid = Errors.InvalidField('age', '-5', 'number >= 0');
  console.assert(invalid.details.field === 'age', 'InvalidField details');
  console.assert(invalid.details.value === '-5', 'InvalidField value');
  console.log('  ✓ InvalidField');
  
  // OperationNotAllowed
  const opNotAllowed = Errors.OperationNotAllowed('wifi_set', 'router', ['wifi_get']);
  console.assert(opNotAllowed.details.op === 'wifi_set', 'OpNotAllowed op');
  console.assert(Array.isArray(opNotAllowed.details.allowed), 'OpNotAllowed allowed');
  console.log('  ✓ OperationNotAllowed');
  
  // PolicyDenied
  const policyDenied = Errors.PolicyDenied('role_denied', { role: 'guest' });
  console.assert(policyDenied.details.reason === 'role_denied', 'PolicyDenied reason');
  console.log('  ✓ PolicyDenied');
  
  // AdapterError
  const adapterErr = Errors.AdapterError('notes', 'note_get', 'DB locked');
  console.assert(adapterErr.details.instanceId === 'notes', 'AdapterError instance');
  console.assert(adapterErr.details.op === 'note_get', 'AdapterError op');
  console.log('  ✓ AdapterError');
  
  console.log('✅ Test 7 PASSED\n');
  return true;
}

// Run all tests
(async () => {
  console.log('═══════════════════════════════════════════════════════');
  console.log('  ERROR MODEL TEST SUITE');
  console.log('═══════════════════════════════════════════════════════');
  
  const results = [
    testAppErrorCreation(),
    testErrorFactories(),
    testSerialization(),
    testErrorWrapping(),
    testRetryability(),
    testErrorChaining(),
    testSpecificErrors(),
  ];
  
  const passed = results.filter(r => r).length;
  const total = results.length;
  
  console.log('═══════════════════════════════════════════════════════');
  console.log('  TEST SUMMARY');
  console.log('═══════════════════════════════════════════════════════');
  console.log(`✅ Passed: ${passed}/${total}`);
  console.log(`❌ Failed: ${total - passed}/${total}`);
  
  if (passed === total) {
    console.log('\n🎉 ALL TESTS PASSED!\n');
    process.exit(0);
  } else {
    console.log('\n❌ SOME TESTS FAILED\n');
    process.exit(1);
  }
})();
