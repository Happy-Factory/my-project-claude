// tests/bank-account.test.ts
import { BankAccount } from '../src/bank-account';

describe('BankAccount', () => {
  it('should deposit money', () => {
    const account = new BankAccount();
    account.deposit(100);
    expect(account.balance).toBe(100);
  });
  it('should not allow negative deposits', () => {
    const account = new BankAccount();
    expect(() => account.deposit(-50)).toThrow('Deposit must be positive');
  });
});
it('should not allow withdrawal exceeding balance', () => {
  const account = new BankAccount();
  account.deposit(100);
  expect(() => account.withdraw(150)).toThrow('Insufficient funds');
});
