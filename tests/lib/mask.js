'use strict';
// Hides email addresses in anything printed: priya.k@example.com → p***@example.com (same rule as Phase 5).
const maskEmail = (t) => String(t).replace(/([^\s@<>"'(),;:])[^\s@<>"'(),;:]*@([^\s@<>"'(),;:]+)/g, '$1***@$2');
module.exports = { maskEmail };
