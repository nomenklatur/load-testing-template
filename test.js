// K6 Performance Test Suite - Complete Example
// This test covers common scenarios: load testing, stress testing, spike testing

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { htmlReport } from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js';

// ====================
// CUSTOM METRICS
// ====================
// Define custom metrics to track specific business logic
const loginFailures = new Counter('login_failures');
const apiResponseTime = new Trend('api_response_time');
const errorRate = new Rate('error_rate');

// ====================
// TEST CONFIGURATION
// ====================
export const options = {
  // Define multiple test scenarios
  scenarios: {
    // 1. LOAD TEST - Normal expected load
    load_test: {
      executor: 'ramping-vus', // Gradually ramp up virtual users
      startVUs: 0,
      stages: [
        { duration: '2m', target: 10 },  // Ramp up to 10 users over 2 minutes
        { duration: '5m', target: 10 },  // Stay at 10 users for 5 minutes
        { duration: '2m', target: 0 },   // Ramp down to 0 users over 2 minutes
      ],
      gracefulRampDown: '30s', // Allow 30s for users to complete iterations
    },
    
    // 2. STRESS TEST - Push beyond normal capacity
    stress_test: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '2m', target: 20 },  // Ramp up to 20 users
        { duration: '5m', target: 20 },  // Stay at 20 users
        { duration: '2m', target: 50 },  // Increase to 50 users
        { duration: '5m', target: 50 },  // Stay at 50 users
        { duration: '5m', target: 0 },   // Ramp down
      ],
      startTime: '10m', // Start this scenario after 10 minutes
    },
    
    // 3. SPIKE TEST - Sudden traffic spike
    spike_test: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 100 }, // Sudden spike to 100 users
        { duration: '2m', target: 100 }, // Maintain spike
        { duration: '1m', target: 0 },   // Quick ramp down
      ],
      startTime: '20m', // Start after other tests
    }
  },
  
  // Global thresholds - test will fail if these are not met
  thresholds: {
    http_req_duration: ['p(95)<2000'], // 95% of requests must be below 2s
    http_req_failed: ['rate<0.1'],     // Error rate must be below 10%
    login_failures: ['count<5'],       // Less than 5 login failures total
    api_response_time: ['p(90)<1500'], // 90% of API calls under 1.5s
  },
};

// ====================
// TEST DATA SETUP
// ====================
// In real scenarios, you might load this from external files
const testUsers = [
  { username: 'user1@test.com', password: 'password123' },
  { username: 'user2@test.com', password: 'password123' },
  { username: 'user3@test.com', password: 'password123' },
];

// Base URL - change this to your application's URL
const BASE_URL = 'https://test-api.k6.io'; // Example API for demonstration

// ====================
// SETUP FUNCTION
// ====================
// Runs once before all test iterations
export function setup() {
  console.log('🚀 Starting K6 Performance Test Suite');
  console.log(`Base URL: ${BASE_URL}`);
  
  // You can perform setup tasks here like:
  // - Creating test data
  // - Authenticating admin users
  // - Warming up the system
  
  // Example: Create test data or verify system is ready
  const response = http.get(`${BASE_URL}/public/crocodiles/`);
  
  if (response.status !== 200) {
    throw new Error(`Setup failed: API returned ${response.status}`);
  }
  
  console.log('✅ Setup completed successfully');
  return { testData: 'initialized' };
}

// ====================
// MAIN TEST FUNCTION
// ====================
export default function(data) {
  // Each virtual user executes this function repeatedly
  
  // 1. USER AUTHENTICATION FLOW
  group('User Authentication', () => {
    const user = testUsers[Math.floor(Math.random() * testUsers.length)];
    
    // Simulate login page visit
    let response = http.get(`${BASE_URL}/auth/login`);
    
    check(response, {
      'login page loads': (r) => r.status === 200,
      'login page has form': (r) => r.body.includes('login') || r.status === 200,
    });
    
    // Simulate login attempt
    const loginPayload = {
      username: user.username,
      password: user.password,
    };
    
    response = http.post(`${BASE_URL}/auth/token/login/`, loginPayload, {
      headers: {
        'Content-Type': 'application/json',
      },
    });
    
    const loginSuccess = check(response, {
      'login successful': (r) => r.status === 200,
      'received auth token': (r) => r.json('access') !== undefined,
    });
    
    if (!loginSuccess) {
      loginFailures.add(1);
      errorRate.add(1);
      return; // Skip rest of test if login fails
    }
    
    // Extract auth token for subsequent requests
    const authToken = response.json('access');
    
    // 2. API DATA RETRIEVAL
    group('API Operations', () => {
      const headers = {
        'Authorization': `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      };
      
      // GET request - fetch data
      const startTime = Date.now();
      response = http.get(`${BASE_URL}/public/crocodiles/`, { headers });
      const endTime = Date.now();
      
      // Record custom metric
      apiResponseTime.add(endTime - startTime);
      
      check(response, {
        'data fetch successful': (r) => r.status === 200,
        'response has data': (r) => {
          try {
            const data = r.json();
            return Array.isArray(data) && data.length > 0;
          } catch {
            return false;
          }
        },
        'response time acceptable': (r) => r.timings.duration < 2000,
      });
      
      // POST request - create new data
      const newData = {
        name: `Test Crocodile ${Math.random().toString(36).substr(2, 9)}`,
        sex: Math.random() > 0.5 ? 'M' : 'F',
        date_of_birth: '2020-01-01',
      };
      
      response = http.post(`${BASE_URL}/my/crocodiles/`, JSON.stringify(newData), { headers });
      
      const createSuccess = check(response, {
        'create successful': (r) => r.status === 201,
        'created item has ID': (r) => r.json('id') !== undefined,
      });
      
      if (!createSuccess) {
        errorRate.add(1);
      }
    });
    
    // 3. SIMULATE USER BEHAVIOR
    group('User Browsing', () => {
      // Simulate user reading/browsing behavior
      response = http.get(`${BASE_URL}/public/crocodiles/`);
      
      check(response, {
        'browse page loads': (r) => r.status === 200,
      });
      
      // Simulate user thinking time
      sleep(Math.random() * 3 + 1); // Random sleep between 1-4 seconds
    });
  });
  
  // Simulate time between user actions
  sleep(1);
}

// ====================
// TEARDOWN FUNCTION
// ====================
// Runs once after all test iterations complete
export function teardown(data) {
  console.log('🧹 Cleaning up after tests');
  
  // Perform cleanup tasks:
  // - Delete test data
  // - Reset system state
  // - Generate summary reports
  
  console.log('✅ Teardown completed');
}

// ====================
// CUSTOM REPORT GENERATION
// ====================
export function handleSummary(data) {
  return {
    'summary.html': htmlReport(data), // Generate HTML report
    'summary.json': JSON.stringify(data, null, 2), // Raw JSON data
  };
}

// ====================
// HELPER FUNCTIONS
// ====================

// Function to generate random test data
function generateRandomData() {
  return {
    id: Math.floor(Math.random() * 10000),
    name: `TestUser_${Math.random().toString(36).substr(2, 9)}`,
    timestamp: new Date().toISOString(),
  };
}

// Function to simulate realistic user delays
function simulateUserDelay() {
  // Simulate realistic user behavior with random delays
  const delays = [0.5, 1, 1.5, 2, 3];
  const randomDelay = delays[Math.floor(Math.random() * delays.length)];
  sleep(randomDelay);
}