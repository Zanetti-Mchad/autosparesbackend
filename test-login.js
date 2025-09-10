const axios = require('axios');

async function testLogin() {
  try {
    console.log('Testing login endpoint...');
    // Enable detailed error logging
    axios.interceptors.request.use(request => {
      console.log('Request:', request.method, request.url);
      console.log('Request data:', JSON.stringify(request.data, null, 2));
      return request;
    });
    
    const response = await axios.post('http://localhost:4210/api/v1/auth/login', {
      email: 'mahadnyanzi@gmail.com',
      password: 'password123'
    });
    console.log('Login successful!');
    console.log('Status code:', response.status);
    console.log('Response data:', JSON.stringify(response.data, null, 2));
  } catch (error) {
    console.error('Login failed!');
    console.error('Status code:', error.response?.status);
    console.error('Error message:', error.response?.data || error.message);
    if (error.response) {
      console.error('Full response:', error.response);
    }
    if (error.stack) {
      console.error('Stack trace:', error.stack);
    }
  }
}

testLogin();
